"""Browser verification with a loopback app and API interception only."""
import base64
import json
import os
import time
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import expect, sync_playwright

origin = "http://127.0.0.1:17895"
backend = "https://kimswvynzehmilqydcgz.supabase.co"

def uuid(n):
    return f"10000000-0000-4000-8000-{n:012d}"

uid, opp = uuid(1), uuid(2)
topics = [dict(id=uuid(index + 10), numero=index, nombre=f"Temario ficticio {index}", subject_id=None)
          for index in range(1, 25)]
exp = int(time.time()) + 86400
user = dict(id=uid, email="profile@example.invalid", email_confirmed_at="2026-01-01",
            role="authenticated", aud="authenticated", created_at="2026-01-01",
            app_metadata={}, user_metadata={})
def b64(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")

access = ".".join([b64({"alg": "HS256", "typ": "JWT"}),
                   b64(dict(sub=uid, exp=exp, role="authenticated", aud="authenticated")),
                   "Zml4dHVyZQ"])
session = dict(access_token=access, refresh_token="fixture-only", token_type="bearer",
               expires_at=exp, expires_in=86400, user=user)
profile = {
    "opposition_id": opp, "exam_precision": "month", "exam_value": "2027-02",
    "practice_days": [1, 3], "questions_per_session": 10, "current_step": "topics",
    "current_topic_id": topics[0]["id"], "status": "draft", "completed_at": None,
    "updated_at": "2026-01-01"
}
marks = {}
saved = []
unexpected = []
profile_reads = []
fail_once = True

def fixture(route):
    global fail_once
    req = route.request
    if req.url.startswith(origin + "/"):
        return route.continue_()
    if not req.url.startswith(backend + "/"):
        if not req.url.startswith("https://fonts."):
            unexpected.append(req.url)
        return route.abort()
    url = urlsplit(req.url)
    name = url.path.rsplit("/", 1)[-1]
    query = parse_qs(url.query)
    headers = {"access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,OPTIONS",
               "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,accept-profile,content-profile"}

    def out(value, status=200):
        route.fulfill(status=status, headers=headers, json=value)

    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=headers)
    if name == "user":
        return out(user)
    if name == "profiles":
        return out([dict(id=uid, nombre="Persona de prueba", active_opposition_id=opp)])
    if name == "oppositions":
        return out([dict(id=opp, code="auxiliar-administrativo-sms", name="Auxiliar SMS")])
    if name == "topics":
        assert query["opposition_id"] == ["eq." + opp]
        return out(topics)
    if name == "product_tour_states":
        return out([dict(user_id=uid, completed_at="2026-01-01", completion_kind="completed")])
    if name in ["preparation_profiles", "topic_self_assessments"]:
        assert query["user_id"] == ["eq." + uid] and query["opposition_id"] == ["eq." + opp]
        profile_reads.append(name)
        return out([profile] if name == "preparation_profiles" else [
            dict(topic_id=topic_id, estimated_percentage=value) for topic_id, value in marks.items()
        ])
    if name == "save_preparation_profile":
        payload = req.post_data_json
        saved.append(payload)
        assert payload["p_opposition_id"] == opp
        assert payload["p_exam_precision"] == "month" and payload["p_exam_value"] == "2027-02"
        assert payload["p_practice_days"] == [1, 3] and payload["p_questions_per_session"] == 10
        assert payload["p_complete"] is False
        assert len(payload["p_topic_assessments"]) == 1
        if fail_once:
            fail_once = False
            return out({"message": "fixture failure"}, 503)
        marks.update(payload["p_topic_assessments"])
        profile["current_topic_id"] = payload["p_current_topic_id"]
        return route.fulfill(status=204, headers=headers)
    if name == "get_my_tests_first_concept_progress" and os.environ.get("TODAY_EDITORIAL"):
        kind = os.environ["TODAY_EDITORIAL"]
        return out([dict(concept_id=uuid(850), topic_number=14, concept_title="Conocimiento de prueba",
                         learner_state=kind, active_primary_question_count=7,
                         distinct_test_questions=2 if kind == "needs_reinforcement" else 0,
                         attention_required=False, doubt_answers=0)])
    if name.startswith("eli25_"):
        unexpected.append(name)
    return out([])

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 320, "height": 780},
                              is_mobile=True, has_touch=True, reduced_motion="reduce")
    ctx.add_init_script("if(location.origin===" + json.dumps(origin) +
                        ") localStorage.setItem('sb-kimswvynzehmilqydcgz-auth-token'," +
                        json.dumps(json.dumps(session)) + ")")
    ctx.route("**/*", fixture)
    page = ctx.new_page()
    page.goto(origin + "/inicio")
    expect(page.get_by_role("heading", name="Hola, Persona")).to_be_visible(timeout=12000)
    editorial = os.environ.get("TODAY_EDITORIAL")
    if editorial:
        title = {"needs_reinforcement": "Vamos a por lo que se te resiste.",
                 "not_evaluated": "Nos queda terreno por explorar.",
                 "mastered": "Prepara tu próximo test"}[editorial]
        expect(page.get_by_role("heading", name=title)).to_be_visible(timeout=12000)
        if editorial == "mastered":
            expect(page.get_by_role("button", name="Configurar test")).to_be_visible()
            expect(page.get_by_text("Vamos a por lo que se te resiste.")).to_have_count(0)
        else:
            expect(page.get_by_role("button", name="Iniciar entrenamiento")).to_be_visible()
        assert not unexpected and not saved
        print(f"PASS Hoy editorial: {editorial}")
        raise SystemExit(0)

    link = page.get_by_role("link", name="Personalización máxima")
    if os.environ.get("PERSONALIZATION_OFF"):
        expect(link).to_have_count(0)
        page.goto(origin + "/personalizacion")
        expect(page.get_by_text("La valoración no está disponible en este momento.")).to_be_visible()
        assert not profile_reads and not saved and not unexpected
        print("PASS disabled: no offer and no preparation data or trial requests")
        raise SystemExit(0)

    expect(link).to_be_visible()
    assert not profile_reads
    link.click()
    expect(page).to_have_url(origin + "/personalizacion")
    progress = page.get_by_role("progressbar", name="Temas valorados")
    expect(progress).to_have_attribute("aria-valuenow", "0")
    next_button = page.get_by_role("button", name="Todavía no lo he estudiado")
    next_button.click()
    expect(page.get_by_text("No se pudo confirmar el guardado.", exact=False)).to_be_visible()
    expect(progress).to_have_attribute("aria-valuenow", "0")
    next_button.click()
    expect(next_button).to_have_attribute("aria-pressed", "true")
    expect(progress).to_have_attribute("aria-valuenow", "1")
    assert marks == {topics[0]["id"]: 0}
    assert len(saved) == 2

    page.get_by_role("link", name="Volver a Hoy").click()
    expect(page).to_have_url(origin + "/inicio")
    page.reload()
    link.click()
    expect(page.get_by_role("heading", name="Temario ficticio 2")).to_be_visible()
    expect(progress).to_have_attribute("aria-valuenow", "1")
    page.get_by_text("Ver mapa de temas", exact=True).click()
    page.get_by_role("button", name="Tema 1: Temario ficticio 1, valorado", exact=True).click()
    page.get_by_role("button", name="Lo estoy estudiando", exact=True).click()
    expect(page.get_by_role("button", name="Lo estoy estudiando", exact=True)).to_have_attribute("aria-pressed", "true")
    expect(progress).to_have_attribute("aria-valuenow", "1")
    assert marks == {topics[0]["id"]: 25}
    assert len(saved) == 3 and not unexpected
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    shots = os.environ.get("PERSONALIZATION_SHOT")
    if shots:
        page.evaluate("window.scrollTo(0, 0)")
        page.screenshot(path=shots, full_page=True, animations="disabled")
    print("PASS 320px: optional entry, failed save and retry, partial resume, topic map, amendment, no trial requests")
