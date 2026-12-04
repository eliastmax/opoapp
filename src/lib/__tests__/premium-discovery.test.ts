// @ts-expect-error bun:test provided by the Bun runtime
import { expect, test } from "bun:test";
import { claimPremiumDiscovery } from "../premium-discovery";

test("claims once for each account and each benefit", () => {
  const seen = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => seen.get(key) ?? null,
    setItem: (key: string, value: string) => {
      seen.set(key, value);
    },
  });
  expect(claimPremiumDiscovery("alpha", "unlimited-new", storage)).toBe(true);
  expect(claimPremiumDiscovery("alpha", "unlimited-new", storage)).toBe(false);
  expect(claimPremiumDiscovery("alpha", "simulation-analysis", storage)).toBe(true);
  expect(claimPremiumDiscovery("beta", "unlimited-new", storage)).toBe(true);
});

test("respects earlier visits and limits repetitions when storage is denied", () => {
  expect(
    claimPremiumDiscovery("already", "unlimited-new", () => ({
      getItem: () => "seen",
      setItem: () => {
        throw new Error("should not write");
      },
    })),
  ).toBe(false);
  const denied = () => {
    throw new Error("storage denied");
  };
  expect(claimPremiumDiscovery("no-storage", "simulation-analysis", denied)).toBe(true);
  expect(claimPremiumDiscovery("no-storage", "simulation-analysis", denied)).toBe(false);
});
