import base64, json, os, time
from playwright.sync_api import sync_playwright,expect
origin="http://127.0.0.1:17895"
backend="https://oponexus-review.invalid"
uuid=lambda n: "10000000-0000-4000-8000-"+str(n).zfill(12)
uid,opp,topic=map(uuid,[1,2,3])
user={"id":uid,"email":"qa@example.invalid","email_confirmed_at":"2026-01-01","role":"authenticated","aud":"authenticated","created_at":"2026-01-01","app_metadata":{},"user_metadata":{}}
enc=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
exp=int(time.time())+3600
token=enc({"alg":"HS256","typ":"JWT"})+"."+enc({"sub":uid,"exp":exp,"aud":"authenticated","role":"authenticated"})+".Zml4dHVyZQ"
session={"access_token":token,"refresh_token":"fixture-only","token_type":"bearer","expires_at":exp,"expires_in":3600,"user":user}
calls=[]
committed={}
legacy_writes=[]
def answer(r):
    req=r.request
    path=req.url.split("?",1)[0].split("/")[-1]
    cors={"access-control-allow-origin":origin,"access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept-profile,content-profile"}
    def out(v,status=200): r.fulfill(status=status,json=v,headers=cors)
    if req.method=="OPTIONS":
        r.fulfill(status=204,headers=cors)
    elif path=="user":out(user)
    elif path=="profiles":out([{"id":uid,"active_opposition_id":opp,"nombre":"Persona de prueba"}])
    elif path=="oppositions":out([{"id":opp,"code":"auxiliar-administrativo-sms","name":"Auxiliar SMS"}])
    elif path=="topics":out([{"id":topic,"numero":1,"nombre":"Tema de prueba","subject_id":None}])
    elif path=="product_tour_states":out([{"user_id":uid,"completed_at":"2026-01-01","completion_kind":"completed"}])
    elif path=="questions":out([{"id":uuid(n)} for n in range(10,25)])
    elif path in ("tests","test_answers") and req.method=="POST":
        legacy_writes.append(path);out({"message":"legacy disabled"},400)
    elif path=="eli25_create_manual_practice":
        p=req.post_data_json
        calls.append(p)
        key=p["p_request_id"]
        if len(calls)==1:
            out({"code":"P0001","message":"OPONEXUS_FREE_DAILY_LIMIT"},400)
        elif key not in committed:
            committed[key]=p
            r.abort("failed")
        else:
            assert committed[key]==p
            out(key)
    else:out([])
with sync_playwright() as pw:
    path=os.environ.get("ELI25_CHROMIUM")
    browser=pw.chromium.launch(executable_path=path,args=["--no-sandbox"])
    ctx=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,reduced_motion="reduce")
    ctx.add_init_script("if(location.hostname==='127.0.0.1') localStorage.setItem('sb-oponexus-review-auth-token',"+json.dumps(json.dumps(session))+")")
    ctx.route("**/*",lambda r:answer(r) if r.request.url.startswith(backend+"/") else r.continue_() if r.request.url.startswith(origin+"/") else r.abort())
    page=ctx.new_page()
    page.goto(origin+"/crear?topic="+topic+"&review=dudas")
    start=page.get_by_role("button",name="Iniciar test",exact=True)
    expect(start).to_be_enabled(timeout=12000)
    page.get_by_role("combobox").click()
    page.get_by_role("option",name="Nunca realizadas",exact=True).click()
    start.evaluate("(button) => { button.click(); button.click(); }")
    expect(page.get_by_text("No quedan suficientes preguntas nuevas para esta selección.",exact=False)).to_be_visible(timeout=7000)
    assert len(calls)==1 and len(committed)==0 and not legacy_writes
    start.click()
    expect(page.get_by_text("No hay conexión con el servicio.",exact=False)).to_be_visible(timeout=7000)
    assert len(calls)==2 and len(committed)==1
    page.reload()
    expect(start).to_be_enabled(timeout=12000)
    page.get_by_role("combobox").click()
    page.get_by_role("option",name="Nunca realizadas",exact=True).click()
    start.click()
    page.wait_for_url("**/test/**",timeout=12000)
    assert len(calls)==3 and calls[1]==calls[2] and len(committed)==1 and not legacy_writes
    print("PASS Chromium móvil: doble toque, rechazo íntegro simulado, pérdida de respuesta tras guardar, recarga y reenvío del mismo ID y orden. Cero escrituras antiguas.")
