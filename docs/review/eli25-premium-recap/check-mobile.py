"""Isolated browser check. Requires Playwright and a built, local review app."""
import base64
import json
import os
import time
from pathlib import Path
from datetime import datetime
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

origin = "http://127.0.0.1:17895"
backend = "https://kimswvynzehmilqydcgz.supabase.co"
uid = "10000000-0000-4000-8000-000000000001"
opp = "10000000-0000-4000-8000-000000000002"
test_id = "10000000-0000-4000-8000-000000000050"
start = "2026-03-26T14:00:00.000Z"
expiry = "2026-04-02T14:00:00.000Z"
exp = int(time.time()) + 86400
user = dict(id=uid, email="test@example.invalid", email_confirmed_at="2026-01-01",
            role="authenticated", aud="authenticated", created_at="2026-01-01",
            app_metadata={}, user_metadata={})


def b64(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")


token = ".".join([b64({"alg": "HS256", "typ": "JWT"}),
                  b64(dict(sub=uid, exp=exp, role="authenticated", aud="authenticated")),
                  "Zml4dHVyZQ"])
session = dict(access_token=token, refresh_token="fixture-only", token_type="bearer",
               expires_at=exp, expires_in=86400, user=user)


def row(n, end, correct, wrong, kind="nuevas"):
    return dict(id=str(n), fecha_inicio=start, fecha_finalizacion=end,
                aciertos=correct, fallos=wrong, tipo=kind)


def run(browser, width, now, rows, active, scenario):
    checks = []
    forbidden = []
    transitioned = False
    saved_answers = {}
    finished = False
    topic_id = "10000000-0000-4000-8000-000000000003"
    previous_id = "10000000-0000-4000-8000-000000000049"
    question_rows = [
        dict(test_id=test_id, test_type="nuevas", completed=False,
             started_at="2026-04-02T13:59:00Z", exam_duration_minutes=None,
             answer_id=f"10000000-0000-4000-8000-{100+i:012d}", answer_order=i,
             question_id=f"10000000-0000-4000-8000-{110+i:012d}", question_code=f"QA-{i}",
             question_text=f"Pregunta ficticia {i}", option_a="Primera opción",
             option_b="Segunda opción", option_c="Tercera opción", option_d="Cuarta opción",
             difficulty="medio", exam_difficulty="media", pedagogical_level="aprendizaje",
             topic_id=topic_id, subtopic_id=None, selected_answer=None,
             marked_doubt=False, confirmed=False, confirmed_at=None)
        for i in [1, 2]
    ]

    def history_record(key, count, end):
        return dict(id=key, user_id=uid, opposition_id=opp, tipo="nuevas",
                    numero_preguntas=count, aciertos=count, fallos=0, sin_responder=0,
                    porcentaje=100, completado=True, fecha_inicio=start,
                    fecha_finalizacion=end, created_at=end, exam_duration_minutes=None,
                    learning_stage=None, stage_free_mode=False)
    scenario_user = dict(user, is_anonymous=True) if scenario == "anonymous" else user
    context = browser.new_context(viewport={"width": width, "height": 844},
                                  is_mobile=True, has_touch=True, reduced_motion="no-preference" if scenario == "partial" else "reduce")
    context.add_init_script(
        "if(location.origin===" + json.dumps(origin) +
        ") localStorage.setItem('sb-kimswvynzehmilqydcgz-auth-token'," +
        json.dumps(json.dumps(dict(session, user=scenario_user))) + ")"
    )

    def route(request):
        nonlocal finished
        req = request.request
        if req.url.startswith(origin + "/"):
            return request.continue_()
        if not req.url.startswith(backend + "/"):
            forbidden.append(req.url)
            return request.abort()
        url = urlsplit(req.url)
        path = url.path.rsplit("/", 1)[-1]
        q = parse_qs(url.query)
        headers = {"access-control-allow-origin": origin,
                   "access-control-allow-methods": "GET,POST,OPTIONS",
                   "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,accept-profile,content-profile"}

        def respond(body, status=200):
            request.fulfill(status=status, headers=headers, json=body)

        if req.method == "OPTIONS":
            return request.fulfill(status=204, headers=headers)
        if path == "user":
            return respond(scenario_user)
        if path == "profiles":
            return respond([dict(id=uid, active_opposition_id=opp, nombre="Persona de prueba")])
        if path == "oppositions":
            return respond([dict(id=opp, code="auxiliar-administrativo-sms", name="Auxiliar SMS")])
        if path == "product_tour_states":
            return respond([dict(user_id=uid, completed_at="2026-01-01", completion_kind="completed")])
        if scenario == "open_expiry":
            if path == "topics":
                return respond([dict(id=topic_id, numero=1, nombre="Tema de prueba", subject_id=None)])
            if path == "get_my_test_session":
                return respond(question_rows)
            if path == "test_answers" and req.method == "PATCH":
                key = q["id"][0].removeprefix("eq.")
                saved_answers[key] = req.post_data_json["respuesta_usuario"]
                return respond([])
            if path == "confirm_test_answer":
                key = req.post_data_json["p_answer_id"]
                assert saved_answers[key] == req.post_data_json["p_selected_answer"]
                checks.append("confirmed after expiry" if transitioned else "confirmed before expiry")
                return respond([dict(confirmed_at=expiry, correct=True,
                                     is_correct=True, correct_answer="A",
                                     explanation="Explicación ficticia")])
            if path == "complete_test":
                assert transitioned and req.post_data_json["p_test_id"] == test_id
                assert len(saved_answers) == 2 and not finished
                finished = True
                checks.append("complete")
                return respond([dict(aciertos=2, fallos=0, sin_responder=0, porcentaje=100)])
            if path == "get_my_completed_test_result":
                assert finished
                return respond(dict(test=history_record(test_id, 2, expiry), answers=[], selection=[]))
            if path == "tests" and "fecha_inicio" not in q and req.method == "GET":
                history = [history_record(previous_id, 3, "2026-03-28T18:00:00Z")]
                if finished:
                    history.insert(0, history_record(test_id, 2, expiry))
                return respond(history)
            if path == "eli25_get_premium_trial":
                return respond([dict(can_start=False, is_active=not transitioned, started_at=start, expires_at=expiry)])
        if path == "get_my_completed_test_result":
            return respond(dict(test=dict(id=test_id, user_id=uid, opposition_id=opp,
                tipo="nuevas", numero_preguntas=10, aciertos=10, fallos=0,
                sin_responder=0, porcentaje=100, completado=True, fecha_inicio=start,
                fecha_finalizacion="2026-04-01T22:00:00Z", created_at=start,
                exam_duration_minutes=None, learning_stage=None, stage_free_mode=False),
                answers=[], selection=[]))
        if path == "eli25_get_free_quota":
            checks.append("quota")
            return respond([dict(remaining=None if active and not transitioned else 8, resets_at="2026-04-04T22:00:00Z")])
        if path == "eli25_trial_simulation_analysis":
            checks.append("analysis")
            return respond([dict(topic_number=1, answered=10, mistakes=3)])
        if path == "eli25_get_premium_trial":
            checks.append("window")
            if scenario in ("first_offer", "first_off"):
                return respond([dict(can_start=scenario == "first_offer", is_active=False, started_at=None, expires_at=None)])
            return respond([dict(can_start=False, is_active=active, started_at=start, expires_at=expiry)])
        if path == "tests" and "fecha_inicio" in q and "fecha_finalizacion" in q:
            assert q["user_id"] == ["eq." + uid] and q["opposition_id"] == ["eq." + opp]
            assert q["completado"] == ["eq.true"] and q["fecha_inicio"] == ["gte." + start]
            expected_cutoff = expiry if not active else "2026-04-01T22:00:00.000Z"
            assert q["fecha_finalizacion"] == ["lte." + expected_cutoff]
            checks.append("activity")
            return respond(rows)
        if req.method not in ["GET", "HEAD"] and not url.path.startswith("/rest/v1/rpc/"):
            forbidden.append(url.path)
        return respond([])

    context.route("**/*", route)
    page = context.new_page()
    if scenario in ("transition", "open_expiry"):
        page.clock.install(time=datetime.fromisoformat(now))
    else:
        page.clock.set_fixed_time(datetime.fromisoformat(now))
    if scenario == "open_expiry":
        recording = os.environ.get("OPEN_EXPIRY_FRAMES")
        frames = []
        if recording:
            capture = Path(recording)
            capture.mkdir(parents=True, exist_ok=True)
            cdp = context.new_cdp_session(page)

            def save_frame(frame):
                cdp.send("Page.screencastFrameAck", {"sessionId": frame["sessionId"]})
                stamp = frame.get("metadata", {}).get("timestamp")
                if stamp is None:
                    return
                path = capture / f"frame-{len(frames):04}.jpg"
                path.write_bytes(base64.b64decode(frame["data"]))
                frames.append((path, stamp))

            cdp.on("Page.screencastFrame", save_frame)
            cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 85, "maxWidth": 390, "maxHeight": 844})
        documents = []
        def count_navigation(req):
            if req.is_navigation_request() and req.frame == page.main_frame:
                documents.append(req.url)
        page.on("request", count_navigation)

        def hold_frame():
            if recording:
                # Evidence only; never slow down the normal regression run.
                page.clock.run_for(900)
                cdp.send("Page.getLayoutMetrics")

        page.goto(origin + "/test/" + test_id)
        expect(page.get_by_role("heading", name="Pregunta ficticia 1")).to_be_visible(timeout=12000)
        hold_frame()
        page.get_by_role("radio").first.click()
        page.get_by_role("button", name="Confirmar respuesta").click()
        page.get_by_role("button", name="Siguiente", exact=True).click()
        expect(page.get_by_role("heading", name="Pregunta ficticia 2")).to_be_visible()
        transitioned = True
        page.clock.fast_forward(20_000)
        page.get_by_role("radio").first.click()
        page.get_by_role("button", name="Confirmar respuesta").click()
        page.get_by_role("button", name="Finalizar", exact=True).click()
        page.get_by_role("button", name="Finalizar y corregir", exact=True).click()
        expect(page).to_have_url(origin + "/resultados/" + test_id, timeout=10000)
        expect(page.get_by_role("heading", name="Resultados")).to_be_visible(timeout=10000)
        hold_frame()
        assert documents == [origin + "/test/" + test_id], documents
        assert [x for x in checks if x == "complete" or x.startswith("confirmed")] == [
            "confirmed before expiry", "confirmed after expiry", "complete"
        ], checks
        page.goto(origin + "/historial")
        expect(page.locator(f'a[href="/resultados/{test_id}"]')).to_have_count(1)
        expect(page.locator(f'a[href="/resultados/{previous_id}"]')).to_have_count(1)
        hold_frame()
        page.goto(origin + "/crear?review=dudas")
        mode = page.get_by_role("combobox")
        expect(mode).to_be_visible(timeout=12000)
        mode.click()
        page.get_by_role("option", name="Nunca realizadas", exact=True).click()
        expect(page.get_by_text("Te quedan 8 preguntas nuevas hoy.", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="30 preguntas · Sin límite con Premium", exact=True)).to_have_count(0)
        if recording:
            hold_frame()
            cdp.send("Page.stopScreencast")
            assert len(frames) >= 5
            entries = []
            for index, (frame, stamp) in enumerate(frames):
                span = frames[index + 1][1] - stamp if index + 1 < len(frames) else 1.5
                entries.extend([f"file {frame.name}", f"duration {max(.05, min(span, 2)):.3f}"])
            entries.append(f"file {frames[-1][0].name}")
            (capture / "timeline.txt").write_text("\n".join(entries) + "\n")
        assert not [item for item in forbidden if not item.startswith("https://fonts.")], forbidden
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    if scenario == "transition":
        with page.expect_response(
            lambda response: response.url.endswith("eli25_get_premium_trial") and
            response.request.method == "POST", timeout=12000
        ):
            page.goto(origin + "/crear?review=dudas")
        mode = page.get_by_role("combobox")
        expect(mode).to_be_visible(timeout=12000)
        mode.click()
        page.get_by_role("option", name="Nunca realizadas", exact=True).click()
        gold = page.get_by_role("button", name="30 preguntas · Sin límite con Premium", exact=True)
        expect(gold).to_be_visible(timeout=12000)
        assert checks.count("quota") == 1
        transitioned = True
        page.clock.fast_forward(20_000)
        expect(page.get_by_text("Te quedan 8 preguntas nuevas hoy.", exact=True)).to_be_visible()
        expect(gold).to_have_count(0)
        expect(page.get_by_role("button", name="30 preguntas · Puede superar el cupo Free", exact=True)).to_be_visible()
        assert checks.count("quota") == 2, checks
        assert not [item for item in forbidden if not item.startswith("https://fonts.")], forbidden
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    if scenario == "discovery":
        page.goto(origin + "/crear?review=dudas")
        hint = page.get_by_text("El dorado marca una ventaja", exact=False)
        mode = page.get_by_role("combobox")
        expect(mode).to_be_visible(timeout=12000)
        mode.click()
        page.get_by_role("option", name="Nunca realizadas", exact=True).click()
        gold = page.get_by_role("button", name="30 preguntas · Sin límite con Premium", exact=True)
        expect(gold).to_be_enabled()
        expect(hint).to_have_count(0)
        gold.click()
        expect(hint).to_be_visible()
        page.get_by_role("button", name="10", exact=True).click()
        expect(hint).to_have_count(0)
        gold.click()
        expect(hint).to_have_count(0)
        page.reload()
        mode.click()
        page.get_by_role("option", name="Nunca realizadas", exact=True).click()
        gold.click()
        expect(hint).to_have_count(0)

        page.goto(origin + "/ajustes")
        analysis = page.get_by_role("button", name="Ver análisis de simulacros")
        expect(analysis).to_be_visible(timeout=12000)
        assert "analysis" not in checks
        explain = page.get_by_text("Con Premium puedes consultar este análisis.", exact=False)
        expect(explain).to_have_count(0)
        analysis.click()
        expect(page.get_by_text("Tema 1: 3 de 10 incorrectas")).to_be_visible()
        expect(explain).to_be_visible()
        page.reload()
        expect(analysis).to_be_visible(timeout=12000)
        analysis.click()
        expect(page.get_by_text("Tema 1: 3 de 10 incorrectas")).to_be_visible()
        expect(explain).to_have_count(0)
        assert checks.count("analysis") == 2
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    if scenario == "anonymous":
        page.goto(origin + "/resumen-premium")
        expect(page.get_by_role("heading", name="No hay un resumen pendiente")).to_be_visible(timeout=12000)
        assert not checks
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    if scenario in ("first_offer", "first_off"):
        with page.expect_response(
            lambda response: response.url.endswith("eli25_get_premium_trial") and
            response.request.method == "POST", timeout=12000
        ):
            page.goto(origin + "/crear?review=dudas")
        mode = page.get_by_role("combobox")
        expect(mode).to_be_visible(timeout=12000)
        mode.click()
        page.get_by_role("option", name="Nunca realizadas", exact=True).click()
        hint = page.get_by_text("Tus 7 días Premium empiezan", exact=False)
        if scenario == "first_offer":
            expect(hint).to_be_visible()
            page.get_by_role("button", name="30", exact=True).click()
            expect(page.get_by_text("¿Nos quedamos cortos?", exact=True)).to_have_count(0)
            expect(page.get_by_text("Te quedan 8 preguntas nuevas hoy.", exact=True)).to_have_count(0)
        else:
            expect(page.get_by_text("Te quedan 8 preguntas nuevas hoy.", exact=True)).to_be_visible()
            expect(hint).to_have_count(0)
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    if scenario == "results":
        page.goto(origin + "/resultados/" + test_id + "?block=guided")
        expect(page.get_by_role("heading", name="Resultados")).to_be_visible(timeout=12000)
        expect(page.get_by_role("link", name="Ver mi resumen")).to_have_count(0)
        assert not checks
        page.goto(origin + "/resultados/" + test_id)
        expect(page.get_by_role("heading", name="Resultados")).to_be_visible(timeout=12000)
        button = page.get_by_role("link", name="Ver mi resumen")
        expect(button).to_be_visible()
        assert "activity" not in checks
        button.click()
        expect(page.get_by_role("heading", name="20 preguntas respondidas")).to_be_visible()
        page.get_by_role("button", name="Omitir resumen").click()
        expect(page).to_have_url(origin + "/inicio")
        page.goto(origin + "/resultados/" + test_id)
        expect(page.get_by_role("heading", name="Resultados")).to_be_visible(timeout=12000)
        expect(button).to_have_count(0)
        context.close()
        print(f"PASS {scenario} ({width}px)")
        return
    page.goto(origin + "/inicio")
    button = page.get_by_role("link", name="Ver mi resumen")
    if scenario in ("early", "off"):
        expect(page.get_by_role("heading", name="Hola, Persona")).to_be_visible(timeout=12000)
        if scenario == "early":
            assert "window" in checks
        else:
            assert checks == []
        expect(button).to_have_count(0)
    else:
        expect(button).to_be_visible(timeout=12000)
        assert "activity" not in checks
        button.click()
        if not rows:
            expect(page.get_by_role("heading", name="Aún queda temario por estrenar.")).to_be_visible()
            page.get_by_role("button", name="Omitir resumen").click()
        else:
            expect(page.get_by_role("heading", name="20 preguntas respondidas")).to_be_visible()
            motion = page.locator(".premium-recap-slide").evaluate("(e) => getComputedStyle(e).animationName")
            assert motion == ("premium-recap-appear" if active else "none")
            shots = os.environ.get("RECAP_SHOTS")
            if shots:
                Path(shots).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(Path(shots) / f"{scenario}-answers.png"), animations="disabled")
            if active:
                expect(page.get_by_text("Tu prueba sigue activa.", exact=False)).to_be_visible()
            page.get_by_role("button", name="Siguiente").click()
            expect(page.get_by_role("heading", name="2 días de estudio")).to_be_visible()
            page.get_by_role("button", name="Atrás").click()
            expect(page.get_by_role("heading", name="20 preguntas respondidas")).to_be_visible()
            page.get_by_role("button", name="Siguiente").click()
            page.get_by_role("button", name="Siguiente").click()
            expect(page.get_by_role("heading", name="1 simulacro completado")).to_be_visible()
            page.get_by_role("button", name="Siguiente").click()
            expect(page.get_by_role("heading", name="Pero nuestra intención sigue siendo perderte como cliente.")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if shots:
                page.screenshot(path=str(Path(shots) / f"{scenario}-plans.png"), animations="disabled", full_page=True)
            page.get_by_role("button", name="Volver a Hoy" if active else "Continuar gratis").click()
        assert "activity" in checks
        expect(page).to_have_url(origin + "/inicio")
        page.reload()
        expect(page.get_by_role("heading", name="Hola, Persona")).to_be_visible(timeout=12000)
        expect(button).to_have_count(0)
    assert not [item for item in forbidden if not item.startswith("https://fonts.")], forbidden
    context.close()
    print(f"PASS {scenario} ({width}px)")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"), args=["--no-sandbox"])
    rows = [row(1, "2026-03-27T18:00Z", 5, 5),
            row(2, "2026-03-28T18:00Z", 10, 0, "simulacro"),
            row(3, "2026-04-03T18:00Z", 120, 0)]
    if os.environ.get("PREMIUM_FIRST_OFFER"):
        run(browser, 390, "2026-04-03T01:00+00:00", [], False, "first_offer")
        run(browser, 390, "2026-04-03T01:00+00:00", [], False, "first_off")
    elif os.environ.get("RECAP_RESULTS"):
        run(browser, 390, "2026-04-03T01:00+00:00", rows, False, "results")
        run(browser, 390, "2026-04-03T01:00+00:00", rows, False, "anonymous")
    elif os.environ.get("PREMIUM_OPEN_EXPIRY"):
        run(browser, 390, "2026-04-02T13:59:45+00:00", [], True, "open_expiry")
    elif os.environ.get("PREMIUM_TRANSITION"):
        run(browser, 390, "2026-04-02T13:59:45+00:00", [], True, "transition")
    elif os.environ.get("PREMIUM_DISCOVERY"):
        run(browser, 390, "2026-04-01T22:00+00:00", [], True, "discovery")
    elif os.environ.get("RECAP_OFF"):
        run(browser, 390, "2026-04-03T01:00+00:00", rows, False, "off")
    else:
        run(browser, 390, "2026-04-01T12:00+00:00", rows, True, "early")
        run(browser, 390, "2026-04-01T22:00+00:00", rows, True, "partial")
        run(browser, 320, "2026-04-03T01:00+00:00", rows, False, "expired")
        run(browser, 390, "2026-04-03T01:00+00:00", [], False, "inactive")
