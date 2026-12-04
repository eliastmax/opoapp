"""Loopback browser acceptance only; auth.example.invalid is always intercepted."""
import base64
import json
import os
import time
from playwright.sync_api import sync_playwright, expect

APP = "http://127.0.0.1:17895"
MOCK = "https://auth.example.invalid"
EMAIL = "release-test@example.invalid"
EXP = int(time.time()) + 3600

def jwt(e):
    def part(obj):
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")
    return part({"typ": "JWT","alg":"HS256"})+"."+part({"exp":EXP,"sub":"00000000-0000-4000-8000-000000000001","email":EMAIL,"scope":e})+".fixture"

def flow(browser, mode):
    context=browser.new_context(viewport={"width":390,"height":845},service_workers="block")
    page=context.new_page()
    events=[]
    user={"id":"00000000-0000-4000-8000-000000000001","email":EMAIL,"aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{}}
    def route_handler(route):
        req=route.request
        if req.url.startswith(APP+"/"):
            return route.continue_()
        if not req.url.startswith(MOCK+"/"):
            return route.abort()
        url=req.url[len(MOCK):].split("?")[0]
        if req.method=="OPTIONS":
            return route.fulfill(status=204,headers={"access-control-allow-origin":APP,"access-control-allow-methods":"GET,POST,PUT,OPTIONS","access-control-allow-headers":"*"})
        body=req.post_data_json if req.post_data else {}
        data={}
        code=200
        events.append((url,body,req.headers.get("authorization")))
        if url=="/auth/v1/signup": data={"user":user}
        elif url=="/auth/v1/verify":
            if body.get("token")!="123456":
                code=400; data={"msg":"Token has expired or is invalid","code":"otp_expired"}
            else:
                data={"access_token":jwt(body.get("type")),"refresh_token":"fake-refresh","token_type":"bearer","expires_in":3600,"user":user}
        elif url=="/auth/v1/user": data=user
        elif url.startswith("/rest/"): data=[]
        return route.fulfill(status=code,headers={"access-control-allow-origin":APP},json=data)
    context.route("**/*",route_handler)
    page.goto(APP+"/auth?mode=signup")
    page.get_by_label("Nombre").fill("Cuenta ficticia")
    page.get_by_label("Correo electrónico").fill(EMAIL)
    page.get_by_label("Contraseña",exact=True).fill("qa-ficticia-1234")
    page.get_by_role("button",name="Crear cuenta",exact=True).click()
    if mode=="off":
        expect(page.get_by_role("heading",name="Revisa tu correo")).to_be_visible()
        expect(page.get_by_role("button",name="Ya tengo un código")).to_have_count(0)
        assert not any(e[0]=="/auth/v1/verify" for e in events)
        context.close()
        return
    expect(page.get_by_role("heading",name="Confirma tu correo")).to_be_visible()
    page.reload()
    page.get_by_role("button",name="Ya tengo un código").click()
    page.get_by_label("Correo de confirmación").fill(EMAIL)
    page.get_by_label("Código de confirmación").fill("000000")
    page.get_by_role("button",name="Confirmar correo").click()
    expect(page.get_by_role("status")).to_contain_text("El código no es válido")
    page.get_by_label("Código de confirmación").fill("123456")
    page.get_by_role("button",name="Confirmar correo").click()
    expect(page.get_by_role("heading",name="Confirma tu correo")).to_have_count(0)
    assert [b["type"] for u,b,_ in events if u=="/auth/v1/verify"]==["signup","signup"]
    assert sum(u=="/auth/v1/signup" for u,_,_ in events)==1
    assert all(u!="/auth/v1/resend" for u,_,_ in events)
    context.close()

    context=browser.new_context(viewport={"width":390,"height":845},service_workers="block")
    context.route("**/*",route_handler)
    page=context.new_page()
    page.goto(APP+"/auth?mode=login")
    page.get_by_role("button",name="¿Olvidaste tu contraseña?").click()
    page.get_by_label("Correo electrónico").fill(EMAIL)
    page.get_by_role("button",name="Enviar código").click()
    page.get_by_label("Código de recuperación").fill("123456")
    page.get_by_role("button",name="Comprobar código").click()
    expect(page.get_by_role("heading",name="Elige una contraseña nueva")).to_be_visible()
    assert page.evaluate("Object.keys(localStorage).filter(k=>k.endsWith('-auth-token')).length") == 0
    page.get_by_label("Nueva contraseña").fill("qa-ficticia-nueva")
    page.get_by_label("Confirma la contraseña").fill("qa-ficticia-nueva")
    page.get_by_role("button",name="Cambiar contraseña").click()
    expect(page.get_by_text("Contraseña cambiada. Ya puedes entrar.")).to_be_visible()
    assert any(u=="/auth/v1/user" and b.get("password")=="qa-ficticia-nueva" and h=="Bearer "+jwt("recovery") for u,b,h in events)
    assert [b["type"] for u,b,_ in events if u=="/auth/v1/verify"][-1]=="recovery"
    assert page.evaluate("Object.keys(localStorage).filter(k=>k.endsWith('-auth-token')).length") == 0
    context.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ["ELI24_CHROMIUM"],args=["--no-sandbox"])
    flow(browser,os.environ.get("ELI23_AUTH_CODE_CHECK","on"))
    browser.close()
print("PASS: loopback email code switch and requested Auth operations verified")
