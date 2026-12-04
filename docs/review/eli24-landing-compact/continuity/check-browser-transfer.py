import base64
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
origin="https://127.0.0.1:17943"
full_local=os.environ.get("ELI24_FULLLOCAL")=="1"
interactive=os.environ.get("ELI24_REVIEW_INTERACTIVE")=="1"
if interactive and not full_local:
  raise SystemExit("La vista manual solo está disponible con el ejecutor local integrado.")
backend="https://kimswvynzehmilqydcgz.supabase.co"
proof=Path(os.environ["ELI24_EVIDENCE_DIR"]) if os.environ.get("ELI24_EVIDENCE_DIR") else None
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ["ELI24_CHROMIUM"],args=["--no-sandbox"],headless=not interactive)
  ctx=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,ignore_https_errors=True,service_workers="block")
  def local(r):
    req=r.request
    if req.url.startswith(origin+"/"):
      return r.continue_()
    if full_local and req.url.startswith(backend+"/"):
      # Browser-side contract keeps its own origin; every request is handled at loopback.
      target=origin+req.url[len(backend):]
      headers={"access-control-allow-origin":origin, "access-control-allow-methods":"GET,POST,OPTIONS",
               "access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept-profile,content-profile,x-supabase-api-version"}
      if req.method=="OPTIONS":
        return r.fulfill(status=204,headers=headers)
      res=ctx.request.fetch(target,method=req.method,headers=req.headers,data=req.post_data_buffer,max_redirects=0)
      return r.fulfill(status=res.status,headers={**res.headers,**headers},body=res.body())
    return r.abort()
  ctx.route("**/*",local)
  page=ctx.new_page()
  recording=os.environ.get("ELI24_RECORD_FRAMES")
  captured=[]
  if recording:
    frames=Path(recording)
    frames.mkdir(parents=True,exist_ok=True)
    tape=ctx.new_cdp_session(page)
    def frame(event):
      tape.send("Page.screencastFrameAck",{"sessionId":event["sessionId"]})
      stamp=event.get("metadata",{}).get("timestamp")
      if stamp is None: return
      path=frames/f"frame-{len(captured):04}.jpg"
      path.write_bytes(base64.b64decode(event["data"]))
      captured.append((path,stamp))
    tape.on("Page.screencastFrame",frame)
    tape.send("Page.startScreencast",{"format":"jpeg","quality":85,"maxWidth":390,"maxHeight":844})
  def evidence_pause():
    if recording: page.wait_for_timeout(600)  # Only to make the visible evidence readable.

  page.goto(origin+"/")
  panel=page.locator("#opn-evaluacion")
  if full_local:
    offer=page.get_by_role("region",name="Por una vez, tú eres el Tribunal.")
    expect(offer.get_by_text("8,99 €/mes",exact=True)).to_be_visible()
  panel.get_by_role("combobox").select_option(os.environ["ELI24_SYNTHETIC_TOPIC"])
  if proof: panel.screenshot(path=proof/"OpoNexus-evaluacion-selector-Prueba.png")
  panel.get_by_role("button",name="Que sea lo que el BOE quiera").click()
  expect(page).to_have_url(origin+"/evaluacion")
  if full_local: expect(offer).to_have_count(0)
  for i in range(1,11):
    expect(panel.get_by_role("heading",name=f"Pregunta {i} de 10",exact=True)).to_be_visible(timeout=9000)
    expect(panel.get_by_text("Explicación sintética.")).to_have_count(0)
    panel.get_by_role("radio",name="Primera" if i<=7 else "Segunda",exact=True).check()
    panel.get_by_role("button",name="Comprobar respuesta").click()
    expect(panel.get_by_text("Explicación sintética.")).to_be_visible()
    if i==3:
      page.reload()
      expect(panel.get_by_role("heading",name="Pregunta 3 de 10",exact=True)).to_be_visible()
      expect(panel.get_by_text("Explicación sintética.")).to_be_visible()
      expect(panel.get_by_role("radio",name="Primera Correcta",exact=True)).to_be_checked()
      # No application session/cookies are shared with an unrelated browser context.
      isolated=browser.new_context(viewport={"width":1440,"height":900},ignore_https_errors=True)
      isolated.route("**/*",local)
      other=isolated.new_page();other.goto(origin+"/")
      expect(other.get_by_role("combobox")).to_be_visible()
      expect(other.get_by_role("heading",name="Pregunta 3 de 10",exact=True)).to_have_count(0)
      isolated.close()
    panel.get_by_role("button",name="Ver mis resultados" if i==10 else "Siguiente pregunta").click()
  expect(panel.get_by_role("heading",name="Ya sabemos por dónde empezar.")).to_be_visible()
  expect(panel.locator(".opn-result-score").get_by_text("7 aciertos · 3 errores",exact=True)).to_be_visible()
  page.get_by_role("heading",name="Ya sabemos por dónde empezar.").scroll_into_view_if_needed()
  if proof: page.screenshot(path=proof/"OpoNexus-evaluacion-resultado-Prueba.png")
  evidence_pause()
  panel.get_by_role("link",name="Guardar mi progreso y continuar").click()
  page.wait_for_url("**/auth?**fromEvaluation=true**")
  expect(page.get_by_role("img",name="OpoNexus",exact=True)).to_be_visible()
  expect(page.get_by_role("heading",name="No vamos a hacerte rellenar una instancia.")).to_be_visible()
  expect(page.get_by_text("Podrás guardar tu evaluación al confirmar el correo.",exact=True)).to_be_visible()
  assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
  if proof: page.screenshot(path=proof/"OpoNexus-registro-evaluacion-Prueba.png")
  page.locator("#signup-name").fill("Cuenta de prueba")
  page.locator("#signup-email").fill("guest-browser-test@example.invalid")
  page.locator("#signup-password").fill("Fixture-only-Password-123")
  page.get_by_role("button",name="Crear cuenta",exact=True).click()
  expect(page.get_by_role("heading",name="Revisa tu correo")).to_be_visible(timeout=12000)
  evidence_pause()
  fixture=ctx.request.post(origin+"/__fixture_confirm")
  assert fixture.ok
  confirmation=fixture.json()["fragment"]
  page.goto(origin+"/auth?mode=login#"+confirmation)
  page.wait_for_url("**/inicio")
  expect(page.get_by_role("heading",name="No empezamos de cero.")).to_be_visible(timeout=12000)
  expect(page.get_by_text("Tu evaluación está guardada.",exact=False)).to_be_visible()
  starter=page.get_by_role("link",name="Empezar mi entrenamiento")
  expect(starter).to_be_visible()
  expect(starter).to_have_attribute("href",f"/crear?topic={os.environ['ELI24_SYNTHETIC_TOPIC']}")
  expect(page.get_by_text("Es evidencia inicial, no una medida del dominio del tema.")).to_be_visible()
  expect(page.get_by_role("heading",name="Tu dominio del temario")).to_have_count(0)
  expect(page.get_by_text("10 preguntas · 7 aciertos",exact=False)).to_be_visible()
  if proof: page.get_by_role("region",name="Evaluación inicial").screenshot(path=proof/"OpoNexus-evaluacion-transferida-Prueba.png")
  if not full_local:
    assert any(c["name"]=="__Host-oponexus-evaluation" for c in ctx.cookies())
    # The response was lost after commit: the cookie remains, so reopen normal auth
    # to retry using the same account and session, not a forged guest action.
    page.goto(origin+"/auth?mode=login")
    page.wait_for_url("**/inicio")
    expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
  assert not any(c["name"]=="__Host-oponexus-evaluation" for c in ctx.cookies())
  page.reload()
  expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
  evidence_pause()
  page.goto(origin+"/historial")
  expect(page.get_by_role("heading",name="Evaluación inicial")).to_be_visible()
  expect(page.get_by_text("Tu historial está vacío",exact=True)).to_have_count(0)
  expect(page.get_by_text("Aún no tienes entrenamientos",exact=True)).to_be_visible()
  expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
  page.reload()
  expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
  if os.environ.get("ELI24_CHECK_STARTER")=="1":
    from datetime import datetime, timezone, timedelta
    def tests_after(route):
      if "completado=eq.true" in route.request.url:
        completed_at=(datetime.now(timezone.utc)-timedelta(minutes=1)).isoformat()
        route.fulfill(json=[dict(id="60000000-0000-4000-8000-000000000001",
                                 aciertos=3,fallos=2,fecha_finalizacion=completed_at)])
      else: route.continue_()
    ctx.route(origin+"/rest/v1/tests?**",tests_after)
    ctx.route(origin+"/rest/v1/rpc/get_my_tests_first_concept_progress",lambda route: route.fulfill(
      json=[dict(concept_id="60000000-0000-4000-8000-000000000002",topic_number=2,
                 concept_title="Conocimiento autenticado de prueba",learner_state="needs_reinforcement",
                 active_primary_question_count=7,distinct_test_questions=2,attention_required=False,
                 doubt_answers=0,safe_accuracy=50)]))
    page.goto(origin+"/inicio")
    expect(page.get_by_role("heading",name="Vamos a por lo que se te resiste.")).to_be_visible()
    expect(page.get_by_role("link",name="Empezar mi entrenamiento")).to_have_count(0)
    expect(page.get_by_role("button",name="Iniciar entrenamiento")).to_be_visible()
    expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
    print("PASS: initial topic suggestion from observed mistakes, and normal recommendation after simulated authenticated activity.")
  if full_local:
    def go(label,path):
      page.get_by_role("link",name=label,exact=True).filter(visible=True).click()
      expect(page).to_have_url(origin+path)
    go("Hoy","/inicio")
    go("Personalización máxima","/personalizacion")
    expect(page.get_by_role("progressbar",name="Temas valorados")).to_have_attribute("aria-valuenow","0")
    go("Volver a Hoy","/inicio")
    go("Entrenar","/crear")
    expect(page.get_by_role("heading",name="Crear test")).to_be_visible()
    go("Progreso","/progreso")
    expect(page.get_by_role("heading",name="Progreso",exact=True)).to_be_visible()
    go("Ajustes","/ajustes")
    expect(page.get_by_role("heading",name="Prueba de Premium")).to_be_visible()
    expect(page.get_by_text("No hay una prueba activa en esta cuenta.",exact=True)).to_be_visible()
    go("Historial","/historial")
    expect(page.get_by_role("region",name="Evaluación inicial").get_by_text("10 preguntas · 7 aciertos",exact=False)).to_have_count(1)
    print("PASS: same local build/account from landing and diagnostic through training, progress, history, personalization and Premium.")
  if recording:
    evidence_pause()
    tape.send("Page.stopScreencast")
    assert len(captured)>=5
    lines=[]
    for i,(path,stamp) in enumerate(captured):
      duration=captured[i+1][1]-stamp if i+1<len(captured) else 1.4
      lines.extend([f"file {path.name}",f"duration {max(.05,min(duration,1.3)):.3f}"])
    lines.append(f"file {captured[-1][0].name}")
    (frames/"timeline.txt").write_text("\n".join(lines)+"\n")
  if interactive:
    go("Hoy","/inicio")
    print("OpoNexus · Vista privada: cuenta y evaluación ficticias cargadas en Hoy. Cierra la pestaña para terminar.",flush=True)
    if not page.is_closed():
      page.wait_for_event("close",timeout=0)
  ctx.close();browser.close()
print("PASS: mobile browser with bundled real app and real isolated PostgreSQL. Guest, 10 questions, resume, result before signup, synthetic email confirmation, single transfer and history. No production Auth or real email.")
