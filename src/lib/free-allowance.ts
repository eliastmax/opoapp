export const FREE_DAILY_NEW_QUESTIONS = 20;
export type FreeQuota = { remaining: number | null; resetsAt: string };
export type QuotaRejection = { scope: string; resetsAt: string };

export function parseFreeQuota(data: unknown): FreeQuota | null {
  if (!Array.isArray(data) || data.length !== 1 || !data[0] || typeof data[0] !== "object")
    return null;
  const row = data[0] as { remaining?: unknown; resets_at?: unknown };
  if (
    (row.remaining !== null && (typeof row.remaining !== "number" ||
      !Number.isInteger(row.remaining) || row.remaining < 0 || row.remaining > FREE_DAILY_NEW_QUESTIONS)) ||
    typeof row.resets_at !== "string" || !Number.isFinite(Date.parse(row.resets_at))
  ) return null;
  return { remaining: row.remaining as number | null, resetsAt: row.resets_at };
}

export function quotaWarning(
  mode: string, requested: number, quota: FreeQuota | null,
) {
  if (mode !== "nuevas" || !quota) return false;
  return requested > (quota.remaining ?? FREE_DAILY_NEW_QUESTIONS);
}

export function rejectionStillApplies(
  rejection: QuotaRejection | null, scope: string, quota: FreeQuota | null,
) {
  return rejection !== null && quota !== null && rejection.scope === scope &&
    rejection.resetsAt === quota.resetsAt && quota.remaining !== null;
}

export const madridQuotaReset = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid", weekday: "long", hourCycle: "h23",
  hour: "2-digit", minute: "2-digit",
});

export function isFreeQuotaRejection(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const {code,message} = error as {code?: unknown; message?: unknown};
  return code === "P0001" && message === "OPONEXUS_FREE_DAILY_LIMIT";
}

/** After a known trial boundary, unlimited access must come from a fresh server read. */
export function quotaCurrentThroughTrialExpiry(
  quota: FreeQuota | null | undefined,
  requestedAt: number | undefined,
  expiresAt: string | null,
  now: number,
) {
  if (!quota) return false;
  const expiry = expiresAt ? Date.parse(expiresAt) : NaN;
  if (quota.remaining !== null || !Number.isFinite(expiry) || now < expiry) return true;
  return requestedAt !== undefined && requestedAt >= expiry;
}
