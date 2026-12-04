import base64, json, time, sys, os
from playwright.sync_api import sync_playwright,expect
origin="http://127.0.0.1:17895"
backend="https://kimswvynzehmilqydcgz.supabase.co"
uuid=lambda n: "10000000-0000-4000-8000-"+str(n).zfill(12)
uid,opp,topic=map(uuid,[1,2,3])
user={"id":uid,"email":"qa@example.invalid","email_confirmed_at":"2026-01-01","role":"authenticated","aud":"authenticated","created_at":"2026-01-01","app_metadata":{},"user_metadata":{}}
enc=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
exp=int(time.time())+86400
token=enc({"alg":"HS256","typ":"JWT"})+"."+enc({"sub":uid,"exp":exp,"aud":"authenticated","role":"authenticated"})+".Zml4dHVyZQ"
session={"access_token":token,"refresh_token":"fixture-only","token_type":"bearer","expires_at":exp,"expires_in":86400,"user":user}
calls=[]
committed={}
legacy_writes=[]
quota_reads=[]
def answer(r):
    global balance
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
    elif path=="eli25_get_free_quota":
        quota_reads.append(path)
        out([{"remaining":balance,"resets_at":reset}])
    elif path=="eli25_create_manual_practice":
        balance=0
        out({"code":"P0001","message":"OPONEXUS_FREE_DAILY_LIMIT"},400)
    else:out([])
reset="2026-12-04T23:00:00.000Z"
def open_view(page,amount,mode="nuevas"):
    global balance
    balance=amount
    page.goto(origin+"/crear?topic="+topic+"&review=dudas")
    expect(page.get_by_role("button",name="Iniciar test",exact=True)).to_be_enabled(timeout=12000)
    if mode=="nuevas":
        page.get_by_role("combobox").click()
        page.get_by_role("option",name="Nunca realizadas",exact=True).click()

with sync_playwright() as pw:
    path=os.environ.get("ELI25_CHROMIUM")
    browser=pw.chromium.launch(executable_path=path,args=["--no-sandbox"])
    ctx=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,reduced_motion="reduce")
    ctx.add_init_script("if(location.hostname==='127.0.0.1') localStorage.setItem('sb-kimswvynzehmilqydcgz-auth-token',"+json.dumps(json.dumps(session))+")")
    ctx.route("**/*",lambda r:answer(r) if r.request.url.startswith(backend+"/") else r.continue_() if r.request.url.startswith(origin+"/") else r.abort())
    page=ctx.new_page()
    from datetime import datetime
    page.clock.install(time=datetime.fromisoformat("2026-12-04T22:59:25+00:00"))
    open_view(page,20)
    if len(sys.argv)>1 and sys.argv[1]=="off":
        expect(page.get_by_text("Te quedan 20 preguntas nuevas hoy.",exact=True)).to_have_count(0)
        expect(page.get_by_role("button",name="30",exact=True)).to_be_visible()
        assert not quota_reads
        print("PASS Chromium móvil: configuración apagada, selector normal y cero consultas de cupo.")
        sys.exit(0)
    expect(page.get_by_text("Te quedan 20 preguntas nuevas hoy.",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="30 preguntas · Puede superar el cupo Free",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="20",exact=True)).to_be_visible()
    open_view(page,8)
    expect(page.get_by_role("button",name="Ajustar a 8 preguntas")).to_be_visible()
    page.get_by_role("button",name="Ajustar a 8 preguntas").click()
    expect(page.get_by_text("Preguntas: 8",exact=True)).to_be_visible()
    open_view(page,0,"dudas")
    expect(page.get_by_text("Te quedan 0 preguntas nuevas.",exact=False)).to_be_visible()
    expect(page.get_by_text("Puedes seguir repasando.",exact=False)).to_be_visible()
    page.get_by_role("button",name="50",exact=True).click()
    expect(page.get_by_role("button",name="Iniciar test",exact=True)).to_be_enabled()
    open_view(page,None)
    expect(page.get_by_role("button",name="30 preguntas · Sin límite con Premium",exact=True)).to_be_visible()
    expect(page.get_by_text("¿Nos quedamos cortos?",exact=True)).to_have_count(0)
    open_view(page,8)
    page.get_by_role("button",name="Iniciar test",exact=True).click()
    stale=page.get_by_text("La selección contenía más preguntas nuevas de las que te quedan.",exact=False)
    expect(stale).to_be_visible()
    expect(page.get_by_text("Te quedan 0 preguntas nuevas.",exact=False)).to_be_visible()
    balance=20
    reset="2026-12-05T23:00:00.000Z"
    page.clock.fast_forward(45_000)
    expect(page.get_by_text("Te quedan 20 preguntas nuevas hoy.",exact=True)).to_be_visible()
    expect(stale).to_have_count(0)
    print("PASS Chromium móvil: saldos 20/8/0, repaso 50 disponible, Champagne discreto, prueba activa y aviso antiguo retirado al renovar el saldo.")
