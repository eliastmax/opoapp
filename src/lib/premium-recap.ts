import type { CompletedTraining } from "./training-overview";

const recapLead = 86_400_000;
const madridDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export type PremiumTrialWindow = { startedAt: string; expiresAt: string };
export type RecapTraining = CompletedTraining & { fecha_inicio: string; tipo: string };

export function parsePremiumTrialWindow(data: unknown): PremiumTrialWindow | null {
  if (!Array.isArray(data) || data.length !== 1) return null;
  const row: unknown = data[0];
  if (
    !row ||
    typeof row !== "object" ||
    !("can_start" in row) ||
    row.can_start !== false ||
    !("is_active" in row) ||
    typeof row.is_active !== "boolean" ||
    !("started_at" in row) ||
    typeof row.started_at !== "string" ||
    !("expires_at" in row) ||
    typeof row.expires_at !== "string"
  )
    return null;
  const start = Date.parse(row.started_at);
  const end = Date.parse(row.expires_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return { startedAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString() };
}

export function premiumRecapWindow(trial: PremiumTrialWindow, now: number) {
  const started = Date.parse(trial.startedAt);
  const expires = Date.parse(trial.expiresAt);
  if (
    ![started, expires, now].every(Number.isFinite) ||
    expires <= started ||
    now < started ||
    now < expires - recapLead
  )
    return null;
  return { started, cutoff: Math.min(now, expires), partial: now < expires };
}

export function buildPremiumRecap(
  tests: readonly RecapTraining[],
  window: NonNullable<ReturnType<typeof premiumRecapWindow>>,
) {
  const byDay = new Map<string, number>();
  const seen = new Set<string>();
  let answered = 0;
  let correct = 0;
  let simulations = 0;
  for (const test of tests) {
    const started = Date.parse(test.fecha_inicio);
    const completed = Date.parse(test.fecha_finalizacion ?? "");
    if (
      ![started, completed].every(Number.isFinite) ||
      started < window.started ||
      (window.partial ? completed > window.cutoff : completed >= window.cutoff) ||
      completed < started ||
      seen.has(test.id)
    )
      continue;
    const { aciertos, fallos } = test;
    if (![aciertos, fallos].every((n) => Number.isSafeInteger(n) && n >= 0)) continue;
    const total = aciertos + fallos;
    if (!total) continue;
    seen.add(test.id);
    answered += total;
    correct += aciertos;
    if (test.tipo === "simulacro") simulations++;
    const day = madridDay.format(completed);
    byDay.set(day, (byDay.get(day) ?? 0) + total);
  }
  const days = Array.from(byDay, ([day, answers]) => ({ day, answers })).sort((a, b) =>
    a.day.localeCompare(b.day),
  );
  return { answered, correct, sessions: seen.size, simulations, days };
}

export const premiumRecapSeenKey = (userId: string, trial: PremiumTrialWindow) =>
  `oponexus:premium-recap:${userId}:${trial.startedAt}`;
