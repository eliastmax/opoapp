export type PremiumDiscovery = "unlimited-new" | "simulation-analysis";
type DiscoveryStore = Pick<Storage, "getItem" | "setItem">;

const seenHere = new Set<string>();

/** Called on a relevant user action, never on a page visit. Browser-local, per account. */
export function claimPremiumDiscovery(
  userId: string,
  benefit: PremiumDiscovery,
  getStorage: () => DiscoveryStore = () => globalThis.localStorage,
) {
  const key = `oponexus:premium-discovery:v1:${userId}:${benefit}`;
  if (seenHere.has(key)) return false;
  seenHere.add(key);
  try {
    const storage = getStorage();
    if (storage.getItem(key) === "seen") return false;
    storage.setItem(key, "seen");
  } catch {
    // When storage is unavailable, the in-memory claim still prevents repeats on this page.
  }
  return true;
}
