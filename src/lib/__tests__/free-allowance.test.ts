// @ts-expect-error bun:test provided by the Bun runtime
import {describe, expect, it} from "bun:test";
import {parseFreeQuota, quotaWarning, rejectionStillApplies} from "../free-allowance";

const reset = "2026-12-05T23:00:00Z";
const row = (remaining: unknown) => [{remaining, resets_at: reset}];

describe("Free 20 selector", () => {
  it("only accepts a real confirmed balance, including zero and an active trial", () => {
    for (const bad of [[], row(21), row(-1), row("8"), row(1.5), [{remaining:8, resets_at:"?"}]])
      expect(parseFreeQuota(bad)).toBeNull();
    expect(parseFreeQuota(row(0))).toEqual({remaining:0, resetsAt:reset});
    expect(parseFreeQuota(row(null))).toEqual({remaining:null, resetsAt:reset});
  });
  it("never marks repetition or mixed totals as exceeding Free", () => {
    const quota = parseFreeQuota(row(8));
    expect(quotaWarning("nuevas",9,quota)).toBe(true);
    expect(quotaWarning("nuevas",8,quota)).toBe(false);
    for(const mode of ["mezcladas","falladas","dudas"])
      expect(quotaWarning(mode,50,quota)).toBe(false);
    expect(quotaWarning("nuevas",30,null)).toBe(false);
    expect(quotaWarning("nuevas",30,parseFreeQuota(row(null)))).toBe(true);
  });
  it("removes a rejection when scope, renewal or entitlement changes", () => {
    const rejection={scope:"test A",resetsAt:reset};
    expect(rejectionStillApplies(rejection,"test A",parseFreeQuota(row(0)))).toBe(true);
    expect(rejectionStillApplies(rejection,"test B",parseFreeQuota(row(0)))).toBe(false);
    expect(rejectionStillApplies(rejection,"test A",{remaining:20,resetsAt:"2026-12-06T23:00:00Z"})).toBe(false);
    expect(rejectionStillApplies(rejection,"test A",parseFreeQuota(row(null)))).toBe(false);
  });
});
