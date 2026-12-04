import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  isTrialReleaseBuild,
  parseTrialReleaseState,
  type TrialReleaseRpc,
} from "@/lib/trial-release";
import {
  buildPremiumRecap,
  parsePremiumTrialWindow,
  premiumRecapSeenKey,
  premiumRecapWindow,
  type RecapTraining,
} from "@/lib/premium-recap";

export const premiumRecapEnabled = isTrialReleaseBuild(
  import.meta.env.VITE_OPONEXUS_TRIAL_RELEASE,
  import.meta.env.VITE_SUPABASE_URL,
);
const api = supabase as unknown as { rpc: TrialReleaseRpc };

export function usePremiumTrialWindow(userId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["eli25-premium-recap-window", userId],
    enabled: premiumRecapEnabled && enabled,
    retry: false,
    refetchInterval: 60_000,
    queryFn: async () => {
      const result = await api.rpc("eli25_get_premium_trial");
      if (result.error) throw result.error;
      return {
        window: parsePremiumTrialWindow(result.data),
        canStart: parseTrialReleaseState(result.data)?.kind === "available",
      };
    },
  });
}

export function usePremiumRecapOffer(userId: string, enabled: boolean) {
  const trial = usePremiumTrialWindow(userId, enabled);
  const window = enabled && premiumRecapEnabled && !trial.isError ? trial.data?.window : null;
  const key = window ? premiumRecapSeenKey(userId, window) : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [, tick] = useState(0);
  const start = window?.startedAt;
  const end = window?.expiresAt;
  useEffect(() => {
    if (!start || !end) return;
    let timeout: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timeout);
      const now = Date.now();
      tick((previous) => previous + 1);
      const next = [Date.parse(end!) - 86_400_000, Date.parse(end!)].find((at) => at > now);
      if (next != null) timeout = setTimeout(sync, Math.min(next - now, 2_147_483_647));
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [start, end]);
  let dismissed = key === dismissedKey;
  if (key) {
    try {
      dismissed ||= globalThis.localStorage.getItem(key) === "seen";
    } catch {
      /* Optional storage */
    }
  }
  const interval = window ? premiumRecapWindow(window, Date.now()) : null;
  return {
    trial,
    window,
    interval,
    show: !!interval && !dismissed,
    dismiss() {
      if (!key) return;
      setDismissedKey(key);
      try {
        globalThis.localStorage.setItem(key, "seen");
      } catch {
        /* Optional storage */
      }
    },
  };
}

export function usePremiumRecapActivity(
  userId: string,
  oppositionId: string | undefined,
  trial: ReturnType<typeof parsePremiumTrialWindow>,
  show: boolean,
) {
  const interval = trial && premiumRecapWindow(trial, Date.now());
  return useQuery({
    queryKey: [
      "eli25-premium-recap-activity",
      userId,
      oppositionId,
      trial?.startedAt,
      trial?.expiresAt,
      interval?.partial,
    ],
    enabled: !!(show && oppositionId && interval),
    retry: false,
    queryFn: async () => {
      const window = trial && premiumRecapWindow(trial, Date.now());
      if (!oppositionId || !window) throw new Error("Resumen no disponible");
      const rows: RecapTraining[] = [];
      const pageSize = 200;
      for (let offset = 0; ; offset += pageSize) {
        const result = await supabase
          .from("tests")
          .select("id, aciertos, fallos, fecha_inicio, fecha_finalizacion, tipo")
          .eq("user_id", userId)
          .eq("opposition_id", oppositionId)
          .eq("completado", true)
          .gte("fecha_inicio", new Date(window.started).toISOString())
          .lte("fecha_finalizacion", new Date(window.cutoff).toISOString())
          .order("fecha_finalizacion")
          .order("id")
          .range(offset, offset + pageSize - 1);
        if (result.error) throw result.error;
        rows.push(...result.data);
        if (result.data.length < pageSize) break;
      }
      return buildPremiumRecap(rows, window);
    },
  });
}
