import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { claimPremiumDiscovery } from "@/lib/premium-discovery";
import { readTrialRelease, type TrialReleaseRpc } from "@/lib/trial-release";

const trialApi = supabase as unknown as { rpc: TrialReleaseRpc };
const rpc: TrialReleaseRpc = (name) => trialApi.rpc(name);
const dateFormat = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Madrid",
});

type AnalysisRow = { topic_number: number; answered: number; mistakes: number };

const analysisApi = supabase as unknown as {
  rpc: (name: "eli25_trial_simulation_analysis") => PromiseLike<{
    data: AnalysisRow[] | null;
    error: unknown;
  }>;
};

function TrialAnalysis({ expiresAt, userId }: { expiresAt: string; userId: string }) {
  const expiry = Date.parse(expiresAt);
  const [rows, setRows] = useState<AnalysisRow[] | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const alive = useRef(false);
  const [analysisHint, setAnalysisHint] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function load() {
    if (Date.now() >= expiry) return;
    setRows(null);
    setStatus("loading");
    try {
      const result = await analysisApi.rpc("eli25_trial_simulation_analysis");
      if (result.error || !result.data) throw new Error();
      if (!alive.current || Date.now() >= expiry) return;
      setRows(result.data);
      if (result.data.length > 0 && claimPremiumDiscovery(userId, "simulation-analysis")) {
        setAnalysisHint(true);
      }
      setStatus("idle");
    } catch {
      if (alive.current && Date.now() < expiry) setStatus("failed");
    }
  }

  if (Date.now() >= expiry) return null;
  return (
    <section id="analisis-simulacros" className="scroll-mt-24 space-y-2 border-t pt-3" aria-label="Análisis de simulacros">
      <h3 className="font-medium">
        Qué temas repasar primero{" "}
        <span className="inline-block rounded-full border border-[#E7C47E] bg-[#FBF0D8] px-2 py-0.5 text-xs font-medium text-[#785522]">
          Premium
        </span>
      </h3>
      <p className="text-sm text-muted-foreground">Fallos por tema en hasta tus cinco últimos simulacros completados. Solo cuenta las respuestas marcadas.</p>
      <Button type="button" variant="outline" disabled={status === "loading"} onClick={load}>
        {status === "loading" ? "Calculando…" : "Ver análisis de simulacros"}
      </Button>
      <div aria-live="polite">
        {status === "failed" && <p className="text-sm">No se pudo consultar el análisis. Comprueba el estado de la prueba.</p>}
        {rows?.length === 0 && <p className="text-sm">Completa un simulacro para ver aquí tus resultados.</p>}
        {analysisHint && rows && rows.length > 0 && (
          <p className="mb-2 text-sm">Con Premium puedes consultar este análisis. Tus simulacros y correcciones siguen en el historial.</p>
        )}
        {rows && rows.length > 0 && (
          <ul className="space-y-1 text-sm">
            {rows.map((row) => (
              <li key={row.topic_number}>Tema {row.topic_number}: {row.mistakes} de {row.answered} incorrectas</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function TrialReleaseCard({ userId }: { userId: string }) {
  const status = useQuery({
    queryKey: ["eli25-trial-release", userId],
    queryFn: () => readTrialRelease(rpc),
    retry: false,
    refetchInterval: 30_000,
  });
  const expiresAt = status.data?.kind === "active" ? status.data.expiresAt : null;
  const [elapsedExpiry, setElapsedExpiry] = useState<string | null>(null);
  useEffect(() => {
    if (!expiresAt) return;
    const deadline = Date.parse(expiresAt);
    let timer: number | undefined;
    function syncExpiry() {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining <= 0) setElapsedExpiry(expiresAt);
      else timer = window.setTimeout(syncExpiry, Math.min(remaining, 2_147_483_647));
    }
    syncExpiry();
    document.addEventListener("visibilitychange", syncExpiry);
    window.addEventListener("focus", syncExpiry);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", syncExpiry);
      window.removeEventListener("focus", syncExpiry);
    };
  }, [expiresAt]);
  const confirmedState = status.isError ? null : status.data;
  const checkingInitially = !status.isFetched && status.isFetching;
  const activeUntil =
    confirmedState && expiresAt && elapsedExpiry !== expiresAt && Date.now() < Date.parse(expiresAt)
      ? expiresAt
      : null;
  return (
    <Card className="space-y-3 p-4" aria-label="Prueba de Premium">
      <div>
        <h2 className="font-medium">Prueba de Premium</h2>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {!confirmedState
            ? checkingInitially
              ? "Comprobando el estado de tu prueba…"
              : "No hemos podido comprobar el estado de tu prueba."
            : confirmedState.kind === "available"
              ? "No hay una prueba activa en esta cuenta."
              : activeUntil
                ? `Activa hasta el ${dateFormat.format(new Date(activeUntil))} (hora peninsular).`
                : "La prueba terminó. Tus tests y tu historial siguen disponibles."}
        </p>
      </div>
      {!confirmedState && !checkingInitially && (
        <Button type="button" variant="outline" disabled={status.isFetching} onClick={() => void status.refetch()}>
          {status.isFetching ? "Comprobando…" : "Volver a comprobar"}
        </Button>
      )}
      {activeUntil && <TrialAnalysis key={`${userId}:${activeUntil}`} expiresAt={activeUntil} userId={userId} />}
    </Card>
  );
}
