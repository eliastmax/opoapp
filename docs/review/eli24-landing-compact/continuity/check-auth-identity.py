import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
origin="http://127.0.0.1:17895"
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ["ELI24_CHROMIUM"],args=["--no-sandbox"])
  for width in (320,390,1280):
    context=browser.new_context(viewport={"width":width,"height":850},reduced_motion="reduce")
    context.route("**/*",lambda route: route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
    page=context.new_page()
    page.goto(origin+"/auth?mode=signup&fromEvaluation=true")
    expect(page.get_by_role("img",name="OpoNexus",exact=True)).to_be_visible()
    expect(page.get_by_role("heading",name="No vamos a hacerte rellenar una instancia.")).to_be_visible()
    expect(page.get_by_text("Podrás guardar tu evaluación al confirmar el correo.",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Crear cuenta",exact=True)).to_have_css("background-color","rgb(121, 73, 237)")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.get_by_label("Nombre").focus()
    expect(page.get_by_label("Nombre")).to_have_css("outline-width","2px")
    if width == 390 and os.environ.get("ELI24_EVIDENCE_DIR"):
      page.screenshot(path=Path(os.environ["ELI24_EVIDENCE_DIR"])/"OpoNexus-registro-evaluacion-Prueba.png")
    page.goto(origin+"/auth?mode=signup")
    expect(page.get_by_role("heading",name="No vamos a hacerte rellenar una instancia.")).to_be_visible()
    expect(page.get_by_text("Podrás guardar tu evaluación al confirmar el correo.",exact=True)).to_have_count(0)
    page.get_by_role("tab",name="Entrar").click()
    expect(page.get_by_role("heading",name="Entra en tu cuenta")).to_be_visible()
    page.get_by_role("button",name="¿Olvidaste tu contraseña?").click()
    expect(page.get_by_role("heading",name="Recuperar contraseña")).to_be_visible()
    expect(page.get_by_role("button",name="Enviar enlace")).to_have_css("background-color","rgb(121, 73, 237)")
    page.get_by_role("button",name="Volver").click()
    expect(page.get_by_role("heading",name="Entra en tu cuenta")).to_be_visible()
    context.close()
print("PASS: verified branded registration, login and recovery at 320/390/1280 px; no external traffic.")
