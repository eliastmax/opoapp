import { GuestAssessment } from "@/components/guest-assessment";
import { LandingOfferReview, showLandingOfferReview } from "@/components/landing-offer-review";
import { LegalLinks } from "@/components/legal-links";
import { OpoNexusWordmark } from "@/components/oponexus-wordmark";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, BookOpenCheck, ChevronDown, Crosshair, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import "./landing.css";

const title = "OpoNexus | Auxiliar Administrativo del Servicio Murciano de Salud";
const description =
  "Descubre qué sabes, qué te falla y qué necesitas estudiar después. Prepara Auxiliar Administrativo del Servicio Murciano de Salud con OpoNexus.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
  }),
  component: Landing,
});

const STEPS = [
  {
    label: "Detecta",
    title: "No te falla todo el tema. Te fallan partes concretas.",
    text: "Mira qué conocimientos has practicado y cuáles conviene reforzar.",
    Icon: Crosshair,
    example: [
      ["Cómputo de plazos", "Conviene reforzar"],
      ["Notificación", "Acierto observado"],
    ],
  },
  {
    label: "Refuerza",
    title: "Nos acordamos de tus errores. Sin rencores.",
    text: "Vuelve a practicar los conocimientos que te han dado guerra.",
    Icon: BookOpenCheck,
    example: [["Cómputo de plazos", "Repaso sugerido"]],
  },
  {
    label: "Evoluciona",
    title: "Las horas de estudio no son una nota de examen.",
    text: "Haber practicado un conocimiento no es lo mismo que dominarlo.",
    Icon: TrendingUp,
    example: [
      ["Cobertura", "Lo que has practicado"],
      ["Dominio", "Lo que has demostrado"],
    ],
  },
] as const;

const FAQ = [
  [
    "¿En qué se diferencia OpoNexus de otras aplicaciones de tests?",
    "No nos limitamos a contar tus aciertos y errores. Identificamos qué conocimientos necesitas reforzar, adaptamos tu preparación y te mostramos cómo evolucionas.",
  ],
  [
    "¿Las preguntas están adaptadas a mi oposición?",
    "Sí. El banco de preguntas está diseñado específicamente para Auxiliar Administrativo del Servicio Murciano de Salud, organizado por temas, conocimientos y niveles de dificultad.",
  ],
  [
    "¿OpoNexus sustituye a mi academia?",
    "No necesariamente. Puedes utilizarlo junto con tu academia, tu temario o tu método de estudio habitual.",
  ],
  [
    "¿Me garantizáis que voy a aprobar?",
    "No. Y desconfiaríamos de quien te lo garantice. Nuestro trabajo es ayudarte a llegar mejor preparado al examen.",
  ],
];

function Landing() {
  const navigate = useNavigate();
  const [openStep, setOpenStep] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    // Keep the existing authenticated entry point without blocking the public HTML.
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active && data.session)
          void navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="opn-page">
      <a className="opn-skip" href="#opn-main">
        Saltar al contenido
      </a>
      <header className="opn-shell opn-header">
        <a className="opn-brand" href="#opn-main">
          <OpoNexusWordmark />
        </a>
        <nav className="opn-nav" aria-label="Navegación principal">
          <a href="#opn-evaluacion">Empezar</a>
          <a href="#opn-metodo">Método</a>
          {showLandingOfferReview && <a href="#opn-planes">Planes</a>}
          <a href="#opn-preguntas">Preguntas frecuentes</a>
        </nav>
        <Link className="opn-login" to="/auth" search={{ mode: "login" }}>
          Entrar <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </header>
      <main id="opn-main" className="opn-shell" tabIndex={-1}>
        <section className="opn-hero" aria-labelledby="opn-title">
          <div className="opn-hero-copy">
            <p className="opn-eyebrow">
              <span aria-hidden="true" /> AUXILIAR ADMINISTRATIVO · SMS
            </p>
            <h1 id="opn-title">
              Queremos perderte <em>como cliente.</em>
            </h1>
            <p className="opn-subhead">
              A ser posible, con plaza fija y todos los trienios por delante.
            </p>
            <p className="opn-lede">
              Descubre qué sabes, qué te falla y qué necesitas estudiar después.
            </p>
          </div>
          <GuestAssessment />
        </section>

        <section className="opn-method" id="opn-metodo" aria-labelledby="opn-method-title">
          <p className="opn-eyebrow">
            <span aria-hidden="true" /> ESTUDIO CON CRITERIO
          </p>
          <h2 id="opn-method-title">
            El Tribunal tiene la fea costumbre de cambiar las preguntas.
          </h2>
          <p className="opn-section-lede">
            Por eso entrenamos tus conocimientos, no tu capacidad para memorizar respuestas.
          </p>
          <div className="opn-steps">
            {STEPS.map(({ label, title: stepTitle, text, Icon, example }, index) => {
              const expanded = openStep === index;
              return (
                <article key={label} className="opn-step">
                  <h3>
                    <button
                      type="button"
                      className="opn-step-toggle"
                      aria-expanded={expanded}
                      aria-controls={`opn-step-${index}`}
                      id={`opn-step-toggle-${index}`}
                      onClick={() => setOpenStep(expanded ? null : index)}
                    >
                      <Icon size={20} aria-hidden="true" />
                      <span>{label}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </h3>
                  <p>{stepTitle}</p>
                  <div
                    id={`opn-step-${index}`}
                    role="region"
                    aria-labelledby={`opn-step-toggle-${index}`}
                    aria-hidden={!expanded}
                    className="opn-step-detail"
                    data-open={expanded}
                  >
                    <div className="opn-step-detail-inner">
                      <p>{text}</p>
                      <figure>
                        <figcaption>Ejemplo ilustrativo</figcaption>
                        <dl>
                          {example.map(([term, value]) => (
                            <div key={term}>
                              <dt>{term}</dt>
                              <dd>{value}</dd>
                            </div>
                          ))}
                        </dl>
                      </figure>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="opn-callout">
            <p>No queremos que seas bueno haciendo tests.</p>
            <p>Queremos que seas bueno haciendo el que importa.</p>
          </div>
        </section>

        <LandingOfferReview />

        <section className="opn-faq" id="opn-preguntas" aria-labelledby="opn-faq-title">
          <h2 id="opn-faq-title">Preguntas frecuentes.</h2>
          <p className="opn-section-lede">Sin necesidad de solicitar cita previa.</p>
          <div className="opn-faq-list">
            {FAQ.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="opn-end" aria-labelledby="opn-end-title">
          <h2 id="opn-end-title">
            Lo nuestro es temporal.
            <br />
            <em>Tu plaza, esperemos que no.</em>
          </h2>
          <Link className="opn-cta" to="/auth" search={{ mode: "signup" }}>
            Empezar mi preparación <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <p>OpoNexus · Rigor académico. El sentido del humor va incluido.</p>
        </section>
      </main>
      <footer className="opn-shell opn-footer">
        <OpoNexusWordmark />
        <LegalLinks />
        <a className="opn-support" href="mailto:soporte@oponexus.es">
          soporte@oponexus.es
        </a>
        <p>
          Plataforma independiente, sin afiliación oficial al Servicio Murciano de Salud ni a las
          administraciones públicas.
        </p>
      </footer>
    </div>
  );
}
