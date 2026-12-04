import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseFreeQuota, quotaCurrentThroughTrialExpiry } from "@/lib/free-allowance";
import { atomicManualPracticeEnabled } from "@/lib/save-manual-practice";
import { premiumRecapEnabled, usePremiumTrialWindow } from "@/hooks/use-premium-recap";

export const freeQuotaQueryKey = ["eli25-free-quota"] as const;
const enabled =
  atomicManualPracticeEnabled &&
  import.meta.env.VITE_OPONEXUS_FREE_QUOTA === "enabled" &&
  premiumRecapEnabled;

export function useFreeQuota(userId: string, eligible: boolean) {
  const query = useQuery({
    queryKey: [...freeQuotaQueryKey, userId],
    enabled: enabled && eligible,
    retry: false,
    refetchInterval: 30_000,
    queryFn: async () => {
      const api = supabase as unknown as {
        rpc(name: "eli25_get_free_quota"): PromiseLike<{ data: unknown; error: unknown }>;
      };
      const requestedAt = Date.now();
      const { data, error } = await api.rpc("eli25_get_free_quota");
      if (error) throw error;
      return { quota: parseFreeQuota(data), requestedAt };
    },
  });
  const grantedUnlimited = query.data?.quota?.remaining === null;
  const trial = usePremiumTrialWindow(userId, enabled && eligible && !!query.data?.quota);
  const expiresAt = trial.isError ? null : (trial.data?.window?.expiresAt ?? null);
  const refetch = query.refetch;
  const refreshed = useRef<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!enabled || !eligible || !expiresAt || !grantedUnlimited) return;
    const expiry = Date.parse(expiresAt);
    const key = `${userId}:${expiresAt}`;
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      const left = expiry - Date.now();
      if (left > 0) timer = setTimeout(sync, Math.min(left, 2_147_483_647));
      else if (refreshed.current !== key) {
        refreshed.current = key;
        tick((version) => version + 1);
        // If a pre-expiry read is in flight, its unlimited answer is not treated as fresh.
        // Cancel a stale refetch (with cached data) and ask the same authoritative RPC again.
        void refetch({ cancelRefetch: true });
      }
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
    };
  }, [eligible, expiresAt, grantedUnlimited, refetch, userId]);
  const data =
    enabled &&
    eligible &&
    quotaCurrentThroughTrialExpiry(
      query.data?.quota,
      query.data?.requestedAt,
      expiresAt,
      Date.now(),
    )
      ? query.data?.quota
      : undefined;
  return {
    ...query,
    data,
    canStartTrial:
      enabled && eligible && !trial.isError && trial.data?.canStart === true && !grantedUnlimited,
  };
}
