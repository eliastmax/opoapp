import { supabase } from "@/integrations/supabase/client";
import { manualPracticeCoordinator, type ManualPracticePayload } from "./manual-practice-request";

export const atomicManualPracticeEnabled = import.meta.env.VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE === "enabled";

export const manualPractice = manualPracticeCoordinator({
  id: () => crypto.randomUUID(),
  now: Date.now,
  getStore: () => window.sessionStorage,
  send: (payload) => {
    const api = supabase as unknown as {
      rpc(name: "eli25_create_manual_practice", args: ManualPracticePayload):
        PromiseLike<{ data: unknown; error: unknown }>;
    };
    return api.rpc("eli25_create_manual_practice", payload);
  },
});
