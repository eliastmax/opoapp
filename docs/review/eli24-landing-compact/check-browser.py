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
    operations = []
    errors = []
    session = None

    def question_state(position):
        return dict(total=10, answered=position-1, completed=False, topicId="fixture-a",
                    question=dict(position=position, prompt=f"Pregunta ficticia {position}",
                                  options=["Una", "Dos", "Tres", "Cuatro"]))

    def fixture(route):
        nonlocal session
        request = route.request
        if request.url == origin + "/api/guest-assessment":
            if request.method == "POST":
                action = request.post_data_json
                operations.append(action)
                if action["action"] == "start":
                    assert session is None and action["topicId"] == "fixture-a"
                    session = question_state(1)
                elif action["action"] == "answer":
                    position = session["question"]["position"]
                    assert action["position"] == position and not session.get("correction")
                    session["answered"] = position
                    session["correction"] = dict(choice=action["choice"], correctChoice=0,
                                                 correct=action["choice"] == 0,
                                                 explanation="Explicación ficticia",
                                                 knowledge="Conocimiento de prueba")
                elif action["action"] == "advance":
                    position = session["question"]["position"]
                    assert action["position"] == position and session.get("correction")
                    if position == 10:
                        session = dict(total=10, answered=10, completed=True, topicId="fixture-a",
                                       question=None, result=dict(correct=10, knowledge=[
                                           dict(name="Conocimiento de prueba", correct=10, incorrect=0)
                                       ]))
                    else:
                        session = question_state(position+1)
                else:
                    raise AssertionError(action)
            return route.fulfill(json=dict(topics=topics if available else [], session=session,
                                           available=available, transferReady=False),
                                 status=200 if available else 503)
        if request.url.startswith(origin + "/"):
            return route.continue_()
        return route.abort()

    ctx.route("**/*", fixture)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin)
    expect(page.get_by_role("heading", level=1)).to_have_count(1)
    expect(page.get_by_role("banner").get_by_role("img", name="OpoNexus")).to_be_visible()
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
        expect(page).to_have_url(origin + "/evaluacion")
        expect(page.get_by_role("banner").get_by_role("img", name="OpoNexus")).to_be_visible()
        expect(page.get_by_role("heading", name="Pregunta 1 de 10")).to_be_focused()
        expect(page.get_by_text("Tema de prueba", exact=True)).to_be_visible()
        expect(page.get_by_role("radio")).to_have_count(4)
        expect(page.get_by_text("Queremos perderte", exact=False)).to_have_count(0)
        expect(page.get_by_role("link", name="Crear cuenta", exact=False)).to_have_count(0)
        assert operations == [dict(action="start", topicId="fixture-a")]
        if width == 390:
            if capture:
                page.screenshot(path=str(Path(capture) / "evaluation-question.png"), animations="disabled")
            for position in range(1, 11):
                expect(page.get_by_role("heading", name=f"Pregunta {position} de 10")).to_be_visible()
                page.get_by_role("radio", name="Una", exact=True).check()
                page.get_by_role("button", name="Comprobar respuesta").click()
                expect(page.get_by_text("Explicación ficticia", exact=True)).to_be_visible()
                if position == 1:
                    page.get_by_role("link", name="Salir").click()
                    expect(page.get_by_role("link", name="Retomar mi evaluación")).to_be_visible()
                    expect(page.get_by_text("Pregunta ficticia 1", exact=True)).to_have_count(0)
                    page.get_by_role("link", name="Retomar mi evaluación").click()
                    page.reload()
                    expect(page.get_by_text("Explicación ficticia", exact=True)).to_be_visible()
                page.get_by_role("button", name="Siguiente pregunta" if position < 10 else "Ver mis resultados").click()
            expect(page.get_by_role("heading", name="Ya sabemos por dónde empezar.")).to_be_focused()
            expect(page.get_by_text("Conocimiento de prueba", exact=True)).to_be_visible()
            if capture:
                page.screenshot(path=str(Path(capture) / "evaluation-result.png"), animations="disabled", full_page=True)

            expect(page.get_by_role("link", name="Crear cuenta y seguir practicando")).to_be_visible()
            assert [a["action"] for a in operations] == ["start"] + ["answer","advance"] * 10
            expect(page.get_by_text("Diez de diez. El Tribunal empieza a tener motivos para preocuparse.", exact=True)).to_be_visible()
            expect(page.locator(".opn-result-score").get_by_text("10 aciertos · 0 errores", exact=True)).to_be_visible()
            for score, headline in [
                (3, "Mejor que estas siete nos hayan pillado aquí."),
                (5, "La mitad ya la tienes. Vamos a por la otra mitad."),
                (0, "Hoy no ha salido. Empecemos por lo básico, que para eso estamos."),
            ]:
                session["result"] = dict(correct=score, knowledge=[
                    dict(name="Conocimiento de prueba", correct=score, incorrect=10-score)
                ])
                page.reload()
                expect(page.get_by_text(headline, exact=True)).to_be_visible()
                expect(page.locator(".opn-result-score").get_by_text(f"{score} aciertos · {10-score} errores", exact=True)).to_be_visible()
                expect(page.get_by_text("Diez preguntas no miden el dominio completo del tema.")).to_be_visible()

    else:
        assert operations == []
        page.goto(origin + "/evaluacion")
        expect(page.get_by_role("link", name="Volver a elegir tema")).to_be_visible()
        expect(page.get_by_role("link", name="Crear cuenta", exact=False)).to_have_count(0)
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    for case in [(320, True, True), (390, False, True), (1280, False, True), (390, True, False)]:
        run(browser, *case)
        print("PASS", *case)
    browser.close()
