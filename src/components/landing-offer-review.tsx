import { Check } from "lucide-react";

export const showLandingOfferReview =
  import.meta.env.VITE_OPONEXUS_COMMERCIAL_COPY_REVIEW === "enabled";

const trialDetails = [
  "Sin tarjeta bancaria.",
  "Sin cobros automáticos.",
  "Tu progreso siempre contigo.",
];

export function LandingOfferReview() {
  if (!showLandingOfferReview) return null;
  return (
    <section className="opn-offer-review" id="opn-planes" aria-labelledby="opn-offer-title">
      <div className="opn-offer-intro">
        <p className="opn-offer-notice">Solo revisión · No se puede contratar desde aquí</p>
        <h2 id="opn-offer-title">Por una vez, tú eres el Tribunal.</h2>
        <p>Examínanos durante siete días. Si no damos la talla, suspéndenos.</p>
        <p>Podrás seguir utilizando OpoNexus gratis. No somos rencorosos.</p>
        <p className="opn-offer-price">
          7 días Premium. <strong>0 euros.</strong>
        </p>
        <ul aria-label="Condiciones de la prueba">
          {trialDetails.map((text) => (
            <li key={text}>
              <Check size={17} aria-hidden="true" />
              {text}
            </li>
          ))}
        </ul>
        <p>La prueba empieza al iniciar tu primer entrenamiento después del registro.</p>
        <p>Después podrás continuar gratis con 20 preguntas nuevas al día.</p>
      </div>
      <div className="opn-offer-plans">
        <h2>Estudiar es gratis. Estudiar sin límites, no.</h2>
        <dl>
          <div>
            <dt>
              Free <strong>0 €</strong>
            </dt>
            <dd>20 preguntas nuevas al día, personalización, historial y correcciones.</dd>
          </div>
          <div>
            <dt>
              Premium <strong>8,99 €/mes</strong>
            </dt>
            <dd>Entrenamiento sin límite diario de preguntas nuevas. Sin permanencia.</dd>
          </div>
        </dl>
        <p>Tarifa especial de 4,99 €/mes solo para el grupo inicial invitado.</p>
        <p>Tu progreso seguirá contigo, decidas lo que decidas.</p>
      </div>
    </section>
  );
}
