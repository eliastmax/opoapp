export type TrialReleaseState =
  | { kind: "available" }
  | { kind: "active"; expiresAt: string }
  | { kind: "expired" };

export type TrialReleaseRpc = (
  name: "eli25_get_premium_trial",
) => PromiseLike<{ data: unknown; error: unknown }>;

export function isTrialReleaseBuild(flag: unknown, backend: unknown): boolean {
  return flag === "enabled" &&
    typeof backend === "string" &&
    backend.replace(/\/$/, "") === "https://kimswvynzehmilqydcgz.supabase.co";
}

export function parseTrialReleaseState(data: unknown): TrialReleaseState | null {
  if (!Array.isArray(data) || data.length !== 1) return null;
  const row: unknown = data[0];
  if (!row || typeof row !== "object") return null;
  if (
    "can_start" in row &&
    row.can_start === true &&
    "is_active" in row &&
    row.is_active === false &&
    "started_at" in row &&
    row.started_at === null &&
    "expires_at" in row &&
    row.expires_at === null
  )
    return { kind: "available" };
  if (
    !("can_start" in row) ||
    row.can_start !== false ||
    !("is_active" in row) ||
    typeof row.is_active !== "boolean" ||
    !("expires_at" in row) ||
    typeof row.expires_at !== "string" ||
    !Number.isFinite(Date.parse(row.expires_at))
  )
    return null;
  return row.is_active
    ? { kind: "active", expiresAt: row.expires_at }
    : { kind: "expired" };
}

export async function readTrialRelease(
  rpc: TrialReleaseRpc,
): Promise<TrialReleaseState | null> {
  const { data, error } = await rpc("eli25_get_premium_trial");
  if (error) return null;
  return parseTrialReleaseState(data);
}
