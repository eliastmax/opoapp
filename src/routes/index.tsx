import { GuestAssessment } from "@/components/guest-assessment";
import { LegalLinks } from "@/components/legal-links";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowRight, BookOpenCheck, Crosshair, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import "./landing.css";

const title = "OpoNexus | Auxiliar Administrativo del Servicio Murciano de Salud";
const description =
  "Descubre qué dominas, qué necesitas reforzar y qué estudiar después. Prepara Auxiliar Administrativo del Servicio Murciano de Salud con OpoNexus.";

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
    label: "Detectamos",
    title: "No te falla todo el tema. Te fallan partes concretas.",
    text: "Descubre qué conocimientos necesitas reforzar.",
    Icon: Crosshair,
    image: {
      slug: "mapa",
      width: 417,
      height: 172,
      alt: "Mapa de temas con indicadores de dominio",
    },
  },
  {
    label: "Reforzamos",
    title: "Nos acordamos de tus errores. Sin rencores.",
    text: "Practica aquello que todavía no has consolidado.",
    Icon: BookOpenCheck,
    image: {
      slug: "refuerzo",
      width: 383,
      height: 75,
      alt: "Sugerencia de refuerzo: cómputo de plazos",
    },
  },
  {
    label: "Comprobamos",
    title: "Las horas de estudio no son una nota de examen.",
    text: "Comprueba tu evolución y distingue lo que has practicado de lo que realmente dominas.",
    Icon: TrendingUp,
    image: {
      slug: "cobertura",
      width: 417,
      height: 185,
      alt: "La interfaz separa el temario trabajado del dominado",
    },
  },
];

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

function Logo() {
  return (
    <img
      className="opn-wordmark"
      src="/brand/oponexus.webp"
      alt="OpoNexus"
      width={640}
      height={161}
    />
  );
}

function Landing() {
  const navigate = useNavigate();
  const [assessmentAvailable, setAssessmentAvailable] = useState(false);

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
          <Logo />
        </a>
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
              Hacer tests está bien. Saber qué necesitas estudiar después está bastante mejor.
            </p>
            <a className="opn-cta" href="#opn-evaluacion">
              {assessmentAvailable ? "Ponme a prueba" : "Ver la evaluación"}{" "}
              <ArrowDown size={18} aria-hidden="true" />
            </a>
            {assessmentAvailable && (
              <p className="opn-note">Gratis. Sin registro. Sin historias.</p>
            )}
          </div>
          <GuestAssessment onAvailability={setAssessmentAvailable} />
        </section>

        <section className="opn-method" aria-labelledby="opn-method-title">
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
            {STEPS.map(({ label: stepLabel, title: stepTitle, text, Icon, image }, index) => (
              <article key={stepTitle} className="opn-step">
                <div className="opn-step-top">
                  <Icon size={22} aria-hidden="true" />
                  <span>
                    0{index + 1}. {stepLabel}
                  </span>
                </div>
                <h3>{stepTitle}</h3>
                <p>{text}</p>
                <figure className="opn-product">
                  <div className="opn-product-frame">
                    <img
                      src={`/brand/ejemplo-${image.slug}.webp`}
                      alt={image.alt}
                      width={image.width}
                      height={image.height}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <figcaption>Captura real · Datos de demostración</figcaption>
                </figure>
              </article>
            ))}
          </div>
          <div className="opn-callout">
            <p>No queremos que seas bueno haciendo tests.</p>
            <p>Queremos que seas bueno haciendo el que importa.</p>
          </div>
        </section>

        {assessmentAvailable && (
          <section className="opn-demo" aria-labelledby="opn-demo-title">
            <div>
              <p className="opn-eyebrow">
                <span aria-hidden="true" /> PRUEBA OPONEXUS
              </p>
              <h2 id="opn-demo-title">Si el Tribunal puntuara por colores, ya tendrías plaza.</h2>
              <p className="opn-section-lede">Pero nos tememos que van a hacerte preguntas.</p>
              <p className="opn-demo-intro">
                Elige un tema. Diez preguntas. Veamos qué ha sobrevivido al subrayador.
              </p>
            </div>
            <div className="opn-demo-back">
              <a className="opn-cta" href="#opn-evaluacion">
                Que sea lo que el BOE quiera <ArrowRight size={18} aria-hidden="true" />
              </a>
            </div>
          </section>
        )}
        <section className="opn-faq" aria-labelledby="opn-faq-title">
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
        <Logo />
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
