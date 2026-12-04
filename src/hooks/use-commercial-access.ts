import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useActiveOpposition } from "@/hooks/use-active-opposition";
import { toUserFacingError } from "@/lib/user-facing-error";
import type { Json } from "@/integrations/supabase/types";

export function useCommercialAccess() {
  const { user } = getRouteApi("/_authenticated").useRouteContext();
  const opposition = useActiveOpposition();
  return useQuery({
    queryKey: ["commercial-access", user.id, opposition.data?.id],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_commercial_access");
      if (error) throw error;
      if (!data?.[0]) throw new Error("Plan no disponible");
      return data[0];
    },
  });
}

type TrainingRequest =
  | { kind: "concept"; concept_ids: string[]; question_count: number }
  | { kind: "v4"; concept_id: string; mode: "review" | "repair" | "verify"; question_count: number }
  | { kind: "simulation"; duration_minutes: number; question_count: number }
  | { kind: "review"; test_id: string; mode: "falladas" | "dudas" }
  | {
      kind: "mixed" | "multi";
      topic_ids: string[];
      subtopic_ids?: string[];
      learning_stage?: string;
      mode: string;
      free_mode?: boolean;
      question_count: number;
    }
  | {
      kind: "level" | "filtered";
      topic_id: string;
      subtopic_ids?: string[];
      learning_stage: string;
      mode?: string;
      free_mode: boolean;
      question_count: number;
    };

type TrainingResult = {
  test_id: string;
  selected_count: number;
  covered_topic_count?: number;
  requested_topic_count?: number;
  covered_stage_count?: number;
};

// The browser remembers only an idempotency key for an unacknowledged request.
// Access, counters, and reuse of that key are decided by PostgreSQL.
const pending = new Map<string, string>();
function pendingId(key: string) {
  try {
    return sessionStorage.getItem(key) ?? pending.get(key);
  } catch {
    return pending.get(key);
  }
}
function storePending(key: string, id?: string) {
  if (id) pending.set(key, id);
  else pending.delete(key);
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory key still covers retries on the current page.
  }
}

export function useCommercialTraining() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = getRouteApi("/_authenticated").useRouteContext();
  const opposition = useActiveOpposition();
  async function start({ kind, ...args }: TrainingRequest, stableId?: string) {
    const key = `opotest.training:${user.id}:${opposition.data?.id}:${kind}:${JSON.stringify(args)}`;
    const id = stableId ?? pendingId(key) ?? crypto.randomUUID();
    if (!stableId) storePending(key, id);
    const result = await supabase.rpc("start_commercial_training", {
      p_request_id: id,
      p_kind: kind,
      p_args: args as Json,
    });
    if (!result.error || (result.error.code && result.status >= 400 && result.status < 500)) {
      if (!stableId && pendingId(key) === id) storePending(key);
    }
    if (result.error) throw result.error;
    await queryClient.invalidateQueries({ queryKey: ["commercial-access", user.id] });
    return result.data as TrainingResult;
  }

  function showError(error: unknown) {
    const message = (error as { message?: string } | null)?.message;
    if (message === "OPOTEST_DAILY_LIMIT" || message === "OPOTEST_PREMIUM_SIMULATION") {
      void queryClient.invalidateQueries({ queryKey: ["commercial-access", user.id] });
      toast.info(
        message === "OPOTEST_DAILY_LIMIT"
          ? "Has alcanzado el límite diario o no quedan preguntas suficientes para esta selección."
          : "El simulacro completo está incluido en Premium.",
        {
          action: {
            label: "Ver Premium",
            onClick: () => void navigate({ to: "/ajustes", hash: "plan" }),
          },
        },
      );
    } else if (message === "OPOTEST_NO_QUESTIONS") {
      toast.info("No hay preguntas disponibles con esos filtros.");
    } else if (message === "OPOTEST_TRAINING_RESET") {
      toast.info("Ese test se eliminó al reiniciar el progreso. Puedes iniciar otro.");
    } else {
      toast.error(toUserFacingError(error).message);
    }
  }

  return { start, showError };
}
