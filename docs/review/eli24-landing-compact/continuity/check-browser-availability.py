import os
from playwright.sync_api import sync_playwright, expect
origin="https://127.0.0.1:17943"
empty=os.environ.get("ELI24_SELECTOR_EMPTY")=="1"
offer_expected=os.environ.get("ELI24_WITH_REVIEW_OFFER")=="1"
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ["ELI24_CHROMIUM"],args=["--no-sandbox"])
  context=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,ignore_https_errors=True)
  def local(route):
    if route.request.url.startswith(origin+"/"): route.continue_()
    else: route.abort()
  context.route("**/*",local)
  page=context.new_page()
  page.goto(origin+"/")
  if offer_expected:
    offer=page.get_by_role("region",name="Por una vez, tú eres el Tribunal.")
    expect(page.get_by_role("link",name="Planes",exact=True)).to_be_visible()
    expect(offer.get_by_text("8,99 €/mes",exact=True)).to_be_visible()
    expect(offer.get_by_role("link")).to_have_count(0)
    expect(offer.get_by_role("button")).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
  panel=page.locator("#opn-evaluacion")
  selector=panel.get_by_role("combobox")
  begin=panel.get_by_role("button",name="Que sea lo que el BOE quiera")
  if empty:
    expect(panel.get_by_text("La evaluación todavía no está disponible.",exact=True)).to_be_visible()
    expect(selector).to_have_count(0)
    expect(begin).to_have_count(0)
    panel.get_by_role("link",name="Crear cuenta").click()
    expect(page).to_have_url(origin+"/auth?mode=signup")
    expect(page.get_by_text("Podrás guardar tu evaluación al confirmar el correo.",exact=True)).to_have_count(0)
  else:
    expect(selector).to_be_enabled()
    options=selector.locator("option")
    assert options.evaluate_all("(options) => options.filter(o => o.value && !o.disabled).map(o => o.value)") == [os.environ["ELI24_SYNTHETIC_TOPIC"]]
    expect(options.filter(has_text="Tema ficticio 2")).to_be_disabled()
    expect(begin).to_be_disabled()
    selector.select_option(os.environ["ELI24_SYNTHETIC_TOPIC"])
    expect(begin).to_be_enabled()
    begin.click()
    expect(page).to_have_url(origin+"/evaluacion")
    expect(page.get_by_role("heading",name="Pregunta 1 de 10",exact=True)).to_be_visible()
    if offer_expected:
      expect(offer).to_have_count(0)
      page.get_by_role("link",name="Salir",exact=True).click()
      expect(page.get_by_role("link",name="Retomar mi evaluación")).to_be_visible()
      expect(offer).to_be_visible()
      page.get_by_role("link",name="Retomar mi evaluación").click()
      expect(page.get_by_role("heading",name="Pregunta 1 de 10",exact=True)).to_be_visible()
      expect(offer).to_have_count(0)
  context.close()
print("PASS: " + ("no topics, clear alternative and normal signup." if empty else "only the eligible theme can start; insufficient theme is disabled."))
