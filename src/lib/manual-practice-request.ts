export type ManualPracticeMode = "nuevas" | "falladas" | "dudas";
export type ManualPracticeRequest = {
  userId: string;
  oppositionId: string;
  context: unknown[];
  mode: ManualPracticeMode;
  stage: string | null;
  freeMode: boolean;
};
export type ManualPracticePayload = {
  p_request_id: string;
  p_question_ids: string[];
  p_mode: ManualPracticeMode;
  p_learning_stage: string | null;
  p_stage_free_mode: boolean;
};
type Pending = { id: string; questions: string[]; expiresAt: number };
type Saved = { data: unknown; error: unknown };
type Runtime = {
  send(payload: ManualPracticePayload): PromiseLike<Saved>;
  getStore(): Storage | undefined;
  id(): string;
  now(): number;
};

const twoHours = 2 * 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function isPending(value: unknown): value is Pending {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Pending>;
  return typeof item.id === "string" && uuid.test(item.id) &&
    typeof item.expiresAt === "number" && Number.isFinite(item.expiresAt) &&
    Array.isArray(item.questions) && item.questions.length > 0 && item.questions.length <= 200 &&
    item.questions.every((id) => typeof id === "string" && uuid.test(id));
}

function definiteRejection(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: string; message?: string };
  return ["22023", "42501", "23514"].includes(code ?? "") ||
    (code === "P0001" && message === "OPONEXUS_FREE_DAILY_LIMIT");
}

export function manualPracticeCoordinator(runtime: Runtime) {
  const pending = new Map<string, Pending>();
  const inflight = new Map<string, Promise<string | null>>();

  function storeForSession() {
    try { return runtime.getStore(); }
    catch { return undefined; }
  }

  function keyFor(request: ManualPracticeRequest) {
    return "oponexus:manual-practice:v1:" + JSON.stringify([
      request.userId, request.oppositionId, request.mode, request.stage, request.freeMode, request.context,
    ]);
  }

  function acknowledge(request: ManualPracticeRequest) {
    const key = keyFor(request);
    pending.delete(key);
    try { storeForSession()?.removeItem(key); } catch { /* optional browser recovery */ }
  }

  function create(request: ManualPracticeRequest, select: () => Promise<string[] | null>) {
    const key = keyFor(request);
    const active = inflight.get(key);
    if (active) return active;

    const run = async () => {
      const session = storeForSession();
      const clear = () => {
        pending.delete(key);
        try { session?.removeItem(key); } catch { /* optional browser recovery */ }
      };
      let previous = pending.get(key);
      if (!previous) {
        try {
          const saved: unknown = JSON.parse(session?.getItem(key) ?? "null");
          if (isPending(saved)) previous = saved;
        } catch { /* optional browser recovery */ }
      }
      if (previous && previous.expiresAt <= runtime.now()) {
        clear();
        previous = undefined;
      }
      if (!previous) {
        const questions = await select();
        if (!questions?.length) return null;
        previous = { id: runtime.id(), questions: [...questions], expiresAt: runtime.now() + twoHours };
        pending.set(key, previous);
        try { session?.setItem(key, JSON.stringify(previous)); } catch { /* retained in memory */ }
      }
      // A transport failure can happen after commit. Retry the same ordered payload, not the selector.
      const result = await runtime.send({
        p_request_id: previous.id,
        p_question_ids: [...previous.questions],
        p_mode: request.mode,
        p_learning_stage: request.stage,
        p_stage_free_mode: request.freeMode,
      });
      if (result.error) {
        if (definiteRejection(result.error)) clear();
        throw result.error;
      }
      if (result.data !== previous.id) throw new Error("Manual practice result could not be confirmed");
      return previous.id;
    };
    const current = run().finally(() => inflight.delete(key));
    inflight.set(key, current);
    return current;
  }

  return { create, acknowledge };
}
