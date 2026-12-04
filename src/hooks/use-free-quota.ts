import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseFreeQuota } from "@/lib/free-allowance";
import { isTrialReleaseBuild } from "@/lib/trial-release";
import { atomicManualPracticeEnabled } from "@/lib/save-manual-practice";

export const freeQuotaQueryKey = ["eli25-free-quota"] as const;
const enabled = atomicManualPracticeEnabled &&
  import.meta.env.VITE_OPONEXUS_FREE_QUOTA === "enabled" &&
  isTrialReleaseBuild(import.meta.env.VITE_OPONEXUS_TRIAL_RELEASE, import.meta.env.VITE_SUPABASE_URL);

export function useFreeQuota(userId: string, eligible: boolean) {
  return useQuery({
    queryKey: [...freeQuotaQueryKey, userId],
    enabled: enabled && eligible,
    retry: false,
    refetchInterval: 30_000,
    queryFn: async () => {
      const api = supabase as unknown as {
        rpc(name: "eli25_get_free_quota"): PromiseLike<{ data: unknown; error: unknown }>;
      };
      const { data,error } = await api.rpc("eli25_get_free_quota");
      if (error) throw error;
      return parseFreeQuota(data);
    },
  });
}
