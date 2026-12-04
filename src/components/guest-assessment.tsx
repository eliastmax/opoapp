import { Link, useNavigate } from "@tanstack/react-router";
import { guestHistoryVisible } from "@/lib/guest-history-release";
import { ArrowRight, Check, ListChecks } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Topic = { id: string; name: string; available?: boolean };
const canAssess = (data?: Status | null) =>
  Boolean(data?.session || data?.topics.some((topic) => topic.available !== false));
type Knowledge = { name: string; correct: number; incorrect: number };
type Correction = {
  correct: boolean;
  correctChoice: number;
  choice?: number;
  explanation: string;
  knowledge: string;
};
type Review = {
  position: number;
  prompt: string;
  selectedAnswer: string;
  correctAnswer: string;
  correct: boolean;
  explanation: string;
  knowledge: string;
};
type Session = {
  topicId?: string;
  total: 10;
  answered: number;
  completed: boolean;
  question: { position: number; prompt: string; options: string[] } | null;
  correction?: Correction | null;
  result?: { correct: number; knowledge: Knowledge[]; corrections?: Review[] } | null;
};
type Status = {
  available?: boolean;
  topics: Topic[];
  session: Session | null;
  transferReady?: boolean;
  expired?: boolean;
};
type Action =
  | { action: "start"; topicId: string }
  | { action: "answer"; position: number; choice: number }
  | { action: "advance"; position: number };

const endpoint = "/api/guest-assessment";
const friendlyError =
  "No hemos podido actualizar tu evaluación. Comprueba tu conexión e inténtalo otra vez.";

function isStatus(value: unknown): value is Status {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<Status>;
  if (!Array.isArray(data.topics)) return false;
  if (!data.topics.every((t) => t && typeof t.id === "string" && typeof t.name === "string"))
    return false;
  if (data.session === null) return true;
  const s = data.session;
  if (
    !s ||
    s.total !== 10 ||
    !Number.isInteger(s.answered) ||
    s.answered < 0 ||
    s.answered > s.total
  )
    return false;
  if (typeof s.completed !== "boolean") return false;
  if (s.completed)
    return Boolean(
      s.result && Number.isInteger(s.result.correct) && Array.isArray(s.result.knowledge),
    );
  const q = s.question;
  return Boolean(
    q &&
    Number.isInteger(q.position) &&
    typeof q.prompt === "string" &&
    Array.isArray(q.options) &&
    q.options.length === 4 &&
    q.options.every((option) => typeof option === "string"),
  );
}

class AssessmentError extends Error {
  constructor(public readonly status: number) {
    super("Assessment unavailable");
  }
}

async function assess(action?: Action, signal?: AbortSignal): Promise<Status> {
  const response = await fetch(endpoint, {
    method: action ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: action ? { "Content-Type": "application/json" } : undefined,
    body: action ? JSON.stringify(action) : undefined,
    signal,
  });
  if (!response.ok) {
    // When the feature is intentionally off, the status endpoint returns a
    // structured response. Keep real network/service failures retryable.
    if (!action && response.status === 503) {
      const unavailable: unknown = await response.json().catch(() => null);
      if (
        isStatus(unavailable) &&
        unavailable.available === false &&
        unavailable.transferReady === false &&
        unavailable.session === null &&
        unavailable.topics.length === 0
      )
        return unavailable;
    }
    throw new AssessmentError(response.status);
  }
  const data: unknown = await response.json();
  if (!isStatus(data)) throw new Error("Assessment unavailable");
  return data;
}

function Result({ session, transferReady }: { session: Session; transferReady: boolean }) {
  const result = session.result;
  if (!result) return null;
  const ranked = result.knowledge
    .slice()
    .sort(
      (a, b) =>
        b.incorrect - a.incorrect || a.correct - b.correct || a.name.localeCompare(b.name, "es"),
    );
  const priorities = ranked.filter((k) => k.incorrect > 0).slice(0, 3);
  const needsWork = priorities.length > 0;
  const message =
    {
      0: "Hoy no ha salido. Empecemos por lo básico, que para eso estamos.",
      3: "Mejor que estas siete nos hayan pillado aquí.",
      5: "La mitad ya la tienes. Vamos a por la otra mitad.",
      10: "Diez de diez. El Tribunal empieza a tener motivos para preocuparse.",
    }[result.correct] ??
    (result.correct >= 8 ? "El subrayador no ha trabajado en balde." : "Así te ha ido.");
  return (
    <div className="opn-assessment-content opn-result">
      <div className="opn-result-score">
        <div
          className="opn-result-ring"
          aria-hidden="true"
          style={{
            background: `conic-gradient(var(--opn-accent) ${(result.correct / session.total) * 100}%, var(--opn-soft) 0)`,
          }}
        >
          <span>
            {result.correct}/{session.total}
          </span>
        </div>
        <div>
          <p className="opn-result-message">{message}</p>
          <p>
            {result.correct} {result.correct === 1 ? "acierto" : "aciertos"} ·{" "}
            {session.total - result.correct}{" "}
            {session.total - result.correct === 1 ? "error" : "errores"}
          </p>
        </div>
      </div>
      <p className="opn-assessment-note">Diez preguntas no miden el dominio completo del tema.</p>
      {needsWork && (
        <p>
          <strong>Empieza por aquí:</strong> {priorities.map((k) => k.name).join(", ")}.
        </p>
      )}
      <ul className="opn-knowledge">
        {ranked.map((k, index) => (
          <li key={`${k.name}-${index}`}>
            <strong>{k.name}</strong>
            <span>
              {k.correct} {k.correct === 1 ? "acierto" : "aciertos"} · {k.incorrect}{" "}
              {k.incorrect === 1 ? "error" : "errores"}
            </span>
            <span>
              {k.incorrect > 0
                ? "Conviene reforzarlo"
                : k.correct > 0
                  ? "Sin errores en esta muestra"
                  : "Evidencia insuficiente"}
            </span>
          </li>
        ))}
      </ul>
      <details className="opn-assessment-review">
        <summary>Cómo leer el resultado</summary>
        <p>
          Solo refleja las preguntas que has contestado. Si un conocimiento no aparece, no se ha
          evaluado aquí.
        </p>
      </details>
      {Array.isArray(result.corrections) && result.corrections.length > 0 && (
        <details className="opn-assessment-review">
          <summary>Revisar mis respuestas</summary>
          <ol>
            {result.corrections.map((c) => (
              <li key={c.position}>
                <strong>{c.prompt}</strong>
                <span>Tu respuesta: {c.selectedAnswer}</span>
                {!c.correct && <span>Respuesta correcta: {c.correctAnswer}</span>}
                <span>{c.explanation}</span>
                <span>Conocimiento: {c.knowledge}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="opn-assessment-call">
        <strong>
          {needsWork
            ? "Ya que hemos descubierto dónde flojeas, sería una pena olvidarlo."
            : "Prueba con otro tema o con un entrenamiento distinto."}
        </strong>
        <span>
          {transferReady
            ? "Crea tu cuenta, conserva tus resultados y continúa tu preparación."
            : "Crea una cuenta si quieres seguir practicando."}
        </span>
      </p>
      <Link
        className="opn-cta"
        to="/auth"
        search={transferReady ? { mode: "signup", fromEvaluation: true } : { mode: "signup" }}
      >
        {transferReady ? "Guardar mi progreso y continuar" : "Crear cuenta y seguir practicando"}{" "}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <p className="opn-assessment-note">Gratis. Sin tarjeta bancaria.</p>
    </div>
  );
}

export function GuestAssessment({ dedicated = false }: { dedicated?: boolean }) {
  const navigate = useNavigate();
  const Heading = dedicated ? "h1" : "h2";
  const [data, setData] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [topic, setTopic] = useState("");
  const [choice, setChoice] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const correctionNode = useRef<HTMLDivElement | null>(null);
  const started = useRef(false);

  async function refresh(action?: Action) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const next = await assess(action, controller.signal);
      if (controller.signal.aborted) return;
      setData(next);
      setExpired(Boolean(next.expired));
      if (action?.action !== "answer" || !next.session?.correction) setChoice(null);
      if (!dedicated && action?.action === "start" && next.session) {
        void navigate({ to: "/evaluacion" });
      }
      if (dedicated && (action || next.session)) {
        queueMicrotask(() =>
          window.requestAnimationFrame(() => {
            if (
              action?.action === "answer" &&
              next.session?.correction &&
              !next.session.completed
            ) {
              correctionNode.current?.focus();
            } else {
              heading.current?.focus();
            }
          }),
        );
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        const status = reason instanceof AssessmentError ? reason.status : null;
        if (status === 410) {
          setExpired(true);
          setData((previous) => (previous ? { ...previous, session: null } : null));
        } else {
          setError(
            status === 429
              ? "Has alcanzado el límite de intentos por ahora. Puedes continuar estudiando desde tu cuenta."
              : friendlyError,
          );
        }
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void refresh();
    }
    return () => {
      request.current?.abort();
      request.current = null;
      started.current = false;
    };
    // First request is browser-only; SSR never handles guest data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const session = data?.session;
  const q = session?.question;
  const topicName = data?.topics.find((item) => item.id === session?.topicId)?.name;
  const correction = session?.correction;
  const availability = canAssess(data);
  const submitAnswer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (q && choice !== null) void refresh({ action: "answer", position: q.position, choice });
  };

  return (
    <section
      className="opn-assessment"
      id="opn-evaluacion"
      aria-labelledby="opn-assessment-title"
      tabIndex={-1}
    >
      <p className="opn-eyebrow">
        <span aria-hidden="true" />{" "}
        {dedicated && topicName
          ? topicName
          : dedicated && session?.completed
            ? "TU RESULTADO"
            : "TU PRIMER ENTRENAMIENTO"}
      </p>
      <Heading id="opn-assessment-title" ref={heading} tabIndex={-1}>
        {dedicated
          ? session?.completed
            ? "Ya sabemos por dónde empezar."
            : q
              ? `Pregunta ${q.position} de ${session?.total}`
              : "Tu evaluación"
          : "Pongamos a prueba tu memoria."}
      </Heading>
      {dedicated && !session && !loading && (
        <div className="opn-assessment-content">
          <p>
            {expired
              ? "Tu evaluación anterior ha caducado."
              : (error ?? "No hay una evaluación abierta en este navegador.")}
          </p>
          <Link className="opn-cta" to="/" hash="opn-evaluacion">
            Volver a elegir tema
          </Link>
        </div>
      )}
      {!dedicated && !availability && (
        <div className="opn-assessment-content">
          {loading ? (
            <p role="status">Comprobando si la evaluación está disponible…</p>
          ) : (
            <>
              <p>
                {error
                  ? "La evaluación no está disponible ahora mismo."
                  : "La evaluación todavía no está disponible."}
              </p>
              <p>Puedes entrar en OpoNexus y seguir preparando la oposición desde tu cuenta.</p>
              <div className="opn-assessment-away">
                <Link className="opn-cta" to="/auth" search={{ mode: "signup" }}>
                  Crear cuenta <ArrowRight size={16} aria-hidden="true" />
                </Link>
                {error && (
                  <button className="opn-retry" type="button" onClick={() => void refresh()}>
                    Reintentar
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {!dedicated && expired && !session && (
        <p className="opn-assessment-note" role="status">
          Tu evaluación anterior ha caducado. Puedes iniciar una nueva cuando esté disponible.
        </p>
      )}
      {!dedicated && session && (
        <div className="opn-assessment-content">
          <p>
            {session.completed
              ? "Tu resultado sigue disponible en este navegador."
              : "Tu evaluación sigue donde la dejaste."}
          </p>
          <Link className="opn-cta" to="/evaluacion">
            {session.completed ? "Ver mi resultado" : "Retomar mi evaluación"}{" "}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      )}
      {!dedicated && availability && !session && (
        <form
          className="opn-assessment-content"
          onSubmit={(event) => {
            event.preventDefault();
            if (data?.topics.some((item) => item.id === topic && item.available !== false)) {
              void refresh({ action: "start", topicId: topic });
            }
          }}
        >
          <label htmlFor="opn-assessment-topic">Elige un tema de Auxiliar SMS</label>
          <select
            id="opn-assessment-topic"
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            disabled={loading}
            required
          >
            <option value="">Selecciona un tema</option>
            {data?.topics.map(({ id, name, available }) => (
              <option key={id} value={id} disabled={available === false}>
                {name}
                {available === false ? " (no disponible para esta evaluación)" : ""}
              </option>
            ))}
          </select>
          <button className="opn-cta" type="submit" disabled={loading || !topic}>
            Que sea lo que el BOE quiera <ArrowRight size={16} aria-hidden="true" />
          </button>
          <ul className="opn-assessment-features" aria-label="Qué incluye la evaluación">
            {["10 preguntas", "Gratis", "Sin registro"].map((item) => (
              <li key={item}>
                <Check size={14} aria-hidden="true" /> {item}
              </li>
            ))}
          </ul>
        </form>
      )}
      {dedicated && availability && session && !session.completed && q && (
        <div className="opn-assessment-content">
          <div className="opn-assessment-progress">
            <progress
              max={session.total}
              value={session.answered}
              aria-label="Preguntas contestadas"
            />
            <span>
              {session.answered}/{session.total} contestadas
            </span>
          </div>
          <form onSubmit={submitAnswer}>
            <fieldset disabled={loading || Boolean(correction)}>
              <legend>{q.prompt}</legend>
              {q.options.map((option, index) => (
                <label
                  key={index}
                  className={`opn-option${correction?.correctChoice === index ? " opn-option-correct" : ""}`}
                >
                  <input
                    type="radio"
                    name="opn-evaluation-choice"
                    value={index}
                    checked={(correction?.choice ?? choice) === index}
                    onChange={() => setChoice(index)}
                  />
                  <span>{option}</span>
                  {correction?.correctChoice === index && (
                    <span className="opn-answer-marker">Correcta</span>
                  )}
                  {correction && (correction.choice ?? choice) === index && !correction.correct && (
                    <span className="opn-answer-marker">Tu respuesta</span>
                  )}
                </label>
              ))}
            </fieldset>
            {!correction && (
              <button className="opn-check" type="submit" disabled={choice === null || loading}>
                Comprobar respuesta <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </form>
          {correction && (
            <>
              <div className="opn-assessment-explanation" tabIndex={-1} ref={correctionNode}>
                <p>
                  <strong>
                    {correction.correct
                      ? "Correcto. Seguimos."
                      : "Mejor equivocarse aquí que delante del Tribunal."}
                  </strong>
                </p>
                <p>{correction.explanation}</p>
                <p>
                  <strong>Conocimiento:</strong> {correction.knowledge}
                </p>
              </div>
              <button
                className="opn-cta"
                type="button"
                onClick={() => void refresh({ action: "advance", position: q.position })}
                disabled={loading}
              >
                {session.answered >= session.total ? "Ver mis resultados" : "Siguiente pregunta"}{" "}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
      {dedicated && session?.completed && (
        <Result
          session={session}
          transferReady={guestHistoryVisible && data?.transferReady === true}
        />
      )}
      {(dedicated || availability) && loading && (
        <p className="opn-assessment-note" role="status">
          Un momento…
        </p>
      )}
      {(availability || (dedicated && session)) && error && (
        <p className="opn-assessment-error" role="alert">
          {error}{" "}
          <button type="button" className="opn-retry" onClick={() => void refresh()}>
            Recargar estado
          </button>
        </p>
      )}
      {!dedicated && !session && (
        <ListChecks className="opn-assessment-icon" size={22} aria-hidden="true" />
      )}
    </section>
  );
}
