import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveOpposition } from "@/hooks/use-active-opposition";
import { usePremiumRecapActivity, usePremiumRecapOffer } from "@/hooks/use-premium-recap";
import "@/components/premium-recap.css";

export const Route = createFileRoute("/_authenticated/resumen-premium")({
  component: PremiumRecapPage,
});

const number = new Intl.NumberFormat("es-ES");
const day = new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" });

function PremiumRecapPage() {
  const { user } = Route.useRouteContext();
  const opposition = useActiveOpposition();
  const eligible =
    opposition.data?.code === "auxiliar-administrativo-sms" && !!user.email_confirmed_at && !user.is_anonymous;
  const offer = usePremiumRecapOffer(user.id, eligible);
  const activity = usePremiumRecapActivity(
    user.id,
    opposition.data?.id,
    offer.window ?? null,
    offer.show,
  );
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [step, activity.isSuccess]);

  function leave() {
    offer.dismiss();
    void navigate({ to: "/inicio", replace: true });
  }

  const data = activity.data;
  if (
    opposition.isPending ||
    (eligible && offer.trial.isLoading) ||
    (offer.show && activity.isPending)
  ) {
    return <p role="status">Preparando tu resumen…</p>;
  }
  if (offer.trial.isError || activity.isError || opposition.isError) {
    return (
      <section className="space-y-4 pt-4">
        <h1 className="text-xl font-semibold">No se ha podido cargar tu resumen</h1>
        <p>Tu progreso sigue guardado. Puedes volver a intentarlo o ir a Hoy.</p>
        <Button
          type="button"
          onClick={() => {
            void opposition.refetch();
            if (eligible) void offer.trial.refetch();
            if (offer.show) void activity.refetch();
          }}
        >
          Volver a intentar
        </Button>
        <Button asChild variant="ghost">
          <Link to="/inicio">Ir a Hoy</Link>
        </Button>
      </section>
    );
  }
  if (!offer.show || !data) {
    return (
      <section className="space-y-4 pt-4">
        <h1 className="text-xl font-semibold">No hay un resumen pendiente</h1>
        <Button asChild>
          <Link to="/inicio">Ir a Hoy</Link>
        </Button>
      </section>
    );
  }

  const pages =
    data.answered === 0
      ? ["empty", "plans"]
      : ["answers", "days", data.simulations > 0 ? "simulations" : "results", "plans"];
  const slide = pages[Math.min(step, pages.length - 1)];
  const last = slide === "plans";
  const peak = Math.max(1, ...data.days.map(({ answers }) => answers));

  return (
    <section className="premium-recap" aria-label="Resumen de la prueba Premium">
      <header className="premium-recap-top">
        <span className="premium-recap-tag">OpoNexus · Premium</span>
        <button type="button" className="premium-recap-link" onClick={leave}>
          Omitir resumen
        </button>
      </header>
      <div
        className="premium-recap-dots"
        role="progressbar"
        aria-label="Pantallas del resumen"
        aria-valuemin={1}
        aria-valuemax={pages.length}
        aria-valuenow={step + 1}
      >
        {pages.map((item, index) => (
          <span key={item} data-filled={index <= step} />
        ))}
      </div>
      <p className="premium-recap-period">
        {offer.interval?.partial
          ? "Tu prueba sigue activa. Esto es lo que llevas hasta ahora."
          : "Tu actividad durante la prueba."}
      </p>
      <div className={`premium-recap-slide premium-recap-${slide}`} key={slide}>
        {slide === "answers" && (
          <>
            <ClipboardCheck aria-hidden="true" size={35} className="premium-recap-accent" />
            <h1 tabIndex={-1} ref={heading}>
              <strong>{number.format(data.answered)}</strong> preguntas respondidas
            </h1>
            <p>
              En {number.format(data.sessions)}{" "}
              {data.sessions === 1 ? "entrenamiento terminado" : "entrenamientos terminados"}.
            </p>
          </>
        )}
        {slide === "days" && (
          <>
            <CalendarDays aria-hidden="true" size={35} className="premium-recap-accent" />
            <h1 tabIndex={-1} ref={heading}>
              <strong>{data.days.length}</strong>{" "}
              {data.days.length === 1 ? "día de estudio" : "días de estudio"}
            </h1>
            <ul className="premium-recap-chart" aria-label="Respuestas por día de finalización">
              {data.days.map((row) => {
                const label = day.format(new Date(row.day));
                return (
                  <li key={row.day}>
                    <span className="sr-only">
                      {row.day}: {row.answers} respuestas.
                    </span>
                    <span aria-hidden="true">{row.answers}</span>
                    <span
                      aria-hidden="true"
                      className="premium-recap-bar"
                      style={
                        {
                          "--bar-height": `${Math.max(8, (row.answers / peak) * 100)}%`,
                        } as CSSProperties
                      }
                    />
                    <span aria-hidden="true">{label}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {(slide === "simulations" || slide === "results") && (
          <>
            <h1 tabIndex={-1} ref={heading}>
              {slide === "simulations" ? (
                <>
                  <strong>{data.simulations}</strong>{" "}
                  {data.simulations === 1 ? "simulacro completado" : "simulacros completados"}
                </>
              ) : (
                <>Recuerda lo que ya has puesto a prueba</>
              )}
            </h1>
            <p>
              <span className="premium-recap-accent">{number.format(data.correct)} aciertos</span>{" "}
              de {number.format(data.answered)} respuestas en tus entrenamientos terminados.
            </p>
          </>
        )}
        {slide === "empty" && (
          <>
            <h1 tabIndex={-1} ref={heading}>
              Aún queda temario por estrenar.
            </h1>
            <p>No hay entrenamientos completados en esta prueba. Puedes seguir a tu ritmo.</p>
          </>
        )}
        {last && (
          <>
            <p className="premium-recap-accent">Nos caes bien.</p>
            <h1 tabIndex={-1} ref={heading}>
              Pero nuestra intención sigue siendo perderte como cliente.
            </h1>
            <p>A ser posible, con plaza fija y todos los trienios por delante.</p>
            <dl className="premium-recap-plans-grid">
              <div>
                <dt>Free · 0 €</dt>
                <dd>20 preguntas nuevas al día.</dd>
              </div>
              <div>
                <dt>Premium</dt>
                <dd>Sin límite diario de preguntas nuevas. Sin permanencia.</dd>
              </div>
            </dl>
            <p className="premium-recap-note">
              Tu progreso seguirá contigo, decidas lo que decidas.
            </p>
            <p className="premium-recap-note">
              La contratación no está disponible en esta revisión.
            </p>
          </>
        )}
      </div>
      <footer className="premium-recap-nav">
        {step > 0 && (
          <button className="premium-recap-link" type="button" onClick={() => setStep(step - 1)}>
            <ArrowLeft size={18} aria-hidden="true" /> Atrás
          </button>
        )}
        <button
          className="premium-recap-next"
          type="button"
          onClick={last ? leave : () => setStep(step + 1)}
        >
          {last ? (offer.interval?.partial ? "Volver a Hoy" : "Continuar gratis") : "Siguiente"}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </footer>
    </section>
  );
}
