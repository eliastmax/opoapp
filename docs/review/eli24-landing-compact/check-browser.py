"""Landing browser regression with fictional API responses and no external network."""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

origin = "http://127.0.0.1:17895"
topics = [
    dict(id="fixture-a", name="Tema de prueba", available=True),
    dict(id="fixture-b", name="Tema sin evaluación", available=False),
]


def run(browser, width, reduced, available):
    ctx = browser.new_context(
        viewport=dict(width=width, height=800),
        is_mobile=width < 700,
        has_touch=width < 700,
        reduced_motion="reduce" if reduced else "no-preference",
    )
    starts = []
    errors = []

    def fixture(route):
        request = route.request
        if request.url == origin + "/api/guest-assessment":
            if request.method == "GET":
                return route.fulfill(json=dict(topics=topics if available else [], session=None, available=available, transferReady=False), status=200 if available else 503)
            starts.append(request.post_data_json)
            return route.fulfill(json=dict(topics=topics, session=dict(total=10, answered=0, completed=False, question=dict(position=1, prompt="Pregunta ficticia", options=["Una", "Dos", "Tres", "Cuatro"]))))
        if request.url.startswith(origin + "/"):
            return route.continue_()
        return route.abort()

    ctx.route("**/*", fixture)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin)
    expect(page.get_by_role("heading", level=1)).to_have_count(1)
    expect(page.locator("#opn-evaluacion")).to_have_count(1)
    question = page.get_by_role("combobox", name="Elige un tema de Auxiliar SMS")
    begin = page.get_by_role("button", name="Que sea lo que el BOE quiera")
    if available:
        expect(question).to_be_visible()
        expect(begin).to_have_count(1)
        expect(begin).to_be_disabled()
        expect(question.locator("option[value=fixture-b]")).to_be_disabled()
        question.select_option("fixture-a")
        expect(begin).to_be_enabled()
        assert begin.bounding_box()["y"] < 650, "the only CTA should be reachable in the first viewport"
    else:
        expect(page.get_by_text("La evaluación todavía no está disponible.")).to_be_visible()
        expect(begin).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.locator(".opn-page").evaluate("n => getComputedStyle(n).getPropertyValue('--opn-accent').trim()") == "#7949ed"
    duration = page.locator(".opn-step-detail").first.evaluate(
        "n => parseFloat(getComputedStyle(n).transitionDuration)"
    )
    assert abs(duration - (0 if reduced else 0.21)) < 0.01, duration
    detect = page.get_by_role("button", name="Detecta", exact=True)
    reinforce = page.get_by_role("button", name="Refuerza", exact=True)
    evolve = page.get_by_role("button", name="Evoluciona", exact=True)
    expect(detect).to_have_attribute("aria-expanded", "false")
    detect.focus()
    page.keyboard.press("Enter")
    expect(detect).to_have_attribute("aria-expanded", "true")
    expect(page.get_by_role("region", name="Detecta")).to_be_visible()
    reinforce.click()
    expect(reinforce).to_have_attribute("aria-expanded", "true")
    expect(detect).to_have_attribute("aria-expanded", "false")
    evolve.click()
    expect(reinforce).to_have_attribute("aria-expanded", "false")
    expect(page.get_by_role("region", name="Evoluciona").get_by_text("Dominio")).to_be_visible()
    evolve.click()
    expect(evolve).to_have_attribute("aria-expanded", "false")
    capture = os.environ.get("ELI24_LANDING_CAPTURE")
    if capture and available:
        page.evaluate("scrollTo(0,0)")
        page.screenshot(path=str(Path(capture) / f"landing-{width}.png"), full_page=True, animations="disabled")
    if available:
        begin.click()
        expect(page.get_by_role("heading", name="Pregunta 1 de 10")).to_be_focused()
        expect(page.get_by_role("radio")).to_have_count(4)
        assert starts == [dict(action="start", topicId="fixture-a")]
    else:
        assert starts == []
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    for case in [(320, True, True), (390, False, True), (1280, False, True), (390, True, False)]:
        run(browser, *case)
        print("PASS", *case)
    browser.close()
