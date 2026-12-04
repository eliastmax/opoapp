import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Gem, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCommercialAccess } from "@/hooks/use-commercial-access";
import { supabase } from "@/integrations/supabase/client";
import { trainingCard } from "@/components/training-visuals";
import { cn } from "@/lib/utils";

const madridDate = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Madrid",
});

const plans = {
  free: "Plan Free",
  premium: "Premium activo",
  expired: "Premium finalizado",
  temporary: "Acceso temporal",
};

export function PremiumLink({ children = "Ver Premium" }: { children?: React.ReactNode }) {
  return (
    <Button asChild variant="outline" className="min-h-11">
      <Link to="/ajustes" hash="plan">
        {children} <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}

export function PremiumPlan() {
  const access = useCommercialAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const status = access.data;
  const eligible = status?.commercial_opposition && status.plan !== "premium";
  const canBuy = eligible && status.checkout_enabled;
  const isTest = status?.payment_mode === "test";

  async function buy() {
    if (busy || !canBuy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await supabase.functions.invoke<{ url?: string; confirmation?: string }>(
        "premium-checkout",
        { body: {} },
      );
      if (result.error) {
        const response = result.error.context;
        const payload =
          response instanceof Response ? await response.json().catch(() => null) : null;
        throw new Error(payload?.error ?? "El pago no está disponible ahora.");
      }
      const url = result.data?.url && new URL(result.data.url);
      if (url && url.origin === "https://checkout.stripe.com") {
        window.location.assign(url.href);
        return;
      }
      if (result.data?.confirmation?.startsWith("/pago?order=")) {
        window.location.assign(result.data.confirmation);
        return;
      }
      throw new Error("No hemos podido abrir el pago.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No hemos podido abrir el pago.");
      setBusy(false);
    }
  }

  return (
    <section
      id="plan"
      aria-labelledby="plan-heading"
      className={cn(trainingCard, "scroll-mt-4 space-y-4 p-5")}
    >
      <div className="flex items-center gap-3">
        <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
          <Gem aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 id="plan-heading" className="font-bold">
            Tu plan
          </h2>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {status
              ? plans[status.plan]
              : access.isError
                ? "Plan no disponible"
                : "Consultando tu acceso…"}
          </p>
        </div>
      </div>
      {access.isError && (
        <Button variant="outline" onClick={() => void access.refetch()}>
          Reintentar
        </Button>
      )}
      {status?.expires_at && (
        <p className="text-sm">
          Acceso hasta el {madridDate.format(new Date(status.expires_at))} (hora peninsular).
        </p>
      )}
      {status?.commercial_opposition && status.remaining !== null && (
        <p className="text-sm text-muted-foreground">
          {status.remaining} de 15 preguntas disponibles hoy. El cupo se renueva a medianoche (hora
          peninsular).
        </p>
      )}
      {status?.commercial_opposition && (
        <>
          <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-bold">OpoTest Premium</h3>
              <strong className="text-xl">9,99 €</strong>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Pago único. 90 días desde la activación. Sin renovación automática.
            </p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {[
                "Preguntas y repasos ilimitados en los 24 temas",
                "Simulacros completos",
                "Detalle pedagógico y estadísticas avanzadas",
              ].map((feature) => (
                <li className="flex gap-2" key={feature}>
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  {feature}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Conservas tu progreso, historial y correcciones al terminar el acceso.
            </p>
          </div>
          {canBuy && (
            <Button
              type="button"
              className="min-h-11 w-full"
              onClick={() => void buy()}
              disabled={busy}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {isTest ? "Continuar al pago de prueba" : "Continuar al pago"}
            </Button>
          )}
          {canBuy && isTest && (
            <p className="text-xs text-muted-foreground">
              Modo de prueba. Este pago no genera un cargo real.
            </p>
          )}
        </>
      )}
      {eligible && !canBuy && <p className="text-sm text-muted-foreground">Pago no disponible.</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
