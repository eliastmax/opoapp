import os
from playwright.sync_api import sync_playwright, expect
origin="http://127.0.0.1:17895"
show=os.environ["ELI25_OFFER_REVIEW"]=="enabled"
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ["ELI24_CHROMIUM"],args=["--no-sandbox"])
  for width in (320,390,1280):
    context=browser.new_context(viewport={"width":width,"height":850},reduced_motion="reduce")
    attempted=[]
    def local(route):
      if route.request.url.startswith(origin+"/"): route.continue_()
      else:
        attempted.append(route.request.url)
        route.abort()
    context.route("**/*",local)
    page=context.new_page()
    page.goto(origin+"/")
    plans=page.get_by_role("link",name="Planes",exact=True)
    offer=page.get_by_role("region",name="Por una vez, tú eres el Tribunal.")
    expect(plans).to_have_count(int(show))
    expect(offer).to_have_count(int(show))
    if show:
      initial_external=set(attempted)
      plans.click()
      expect(offer).to_be_visible()
      expect(offer.get_by_text("8,99 €/mes",exact=True)).to_be_visible()
      expect(offer.get_by_text("Tarifa especial de 4,99 €/mes solo para el grupo inicial invitado.",exact=True)).to_be_visible()
      expect(offer.get_by_text("La prueba empieza al iniciar tu primer entrenamiento después del registro.",exact=True)).to_be_visible()
      expect(offer.get_by_text("Después podrás continuar gratis con 20 preguntas nuevas al día.",exact=True)).to_be_visible()
      expect(offer.get_by_text("Sin cobros automáticos.",exact=True)).to_be_visible()
      expect(offer.get_by_role("button")).to_have_count(0)
      expect(offer.get_by_role("link")).to_have_count(0)
      assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
      assert not any("stripe" in url or "checkout" in url for url in attempted)
      assert set(attempted) == initial_external, set(attempted) - initial_external
    else:
      expect(page.get_by_text("8,99 €/mes",exact=True)).to_have_count(0)
      expect(page.get_by_text("0 euros.",exact=True)).to_have_count(0)
    context.close()
print("PASS: review offer visibility and no checkout at 320, 390 and 1280 px.")
