// @ts-expect-error bun:test provided by the Bun runtime
import { describe, expect, it } from "bun:test";
import {
  manualPracticeCoordinator,
  type ManualPracticePayload,
  type ManualPracticeRequest,
} from "../manual-practice-request";

const uuid = (id: number) => "10000000-0000-4000-8000-" + String(id).padStart(12, "0");
const selection = [uuid(11), uuid(12)];
const request: ManualPracticeRequest = {
  userId: uuid(1), oppositionId: uuid(2), mode: "nuevas", stage: "aprendizaje",
  freeMode: false, context: ["crear", "tema-4", 10],
};
function fixture() {
  const values = new Map<string, string>();
  let seq = 100;
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage;
  const base = { getStore: () => store, id: () => uuid(++seq), now: () => 1_000 };
  return { base, values };
}

describe("manual practice recovery", () => {
  it("coalesces a double submission before selection resolves", async () => {
    const { base } = fixture();
    let selections = 0;
    const sends: ManualPracticePayload[] = [];
    const saves = manualPracticeCoordinator({
      ...base,
      send: async (payload) => {
        sends.push(payload);
        return { data: payload.p_request_id, error: null };
      },
    });
    let unblock!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const select = async () => { selections++; await waiting; return selection; };
    const a = saves.create(request, select);
    const b = saves.create(request, select);
    unblock();
    expect(await Promise.all([a, b])).toEqual([uuid(101), uuid(101)]);
    expect(selections).toBe(1);
    expect(sends).toHaveLength(1);
  });

  it("reuses the exact request after the connection drops, including on reload", async () => {
    const { base, values } = fixture();
    const seen: ManualPracticePayload[] = [];
    const first = manualPracticeCoordinator({
      ...base, send: async (p) => { seen.push(p); throw new Error("failed to fetch"); },
    });
    await expect(first.create(request, async () => selection)).rejects.toThrow("failed to fetch");
    const reloaded = manualPracticeCoordinator({
      ...base, send: async (p) => { seen.push(p); return { data: p.p_request_id, error: null }; },
    });
    const reused = await reloaded.create(request, async () => { throw new Error("must not select again"); });
    expect(reused).toBe(uuid(101));
    expect(seen).toEqual([seen[0], seen[0]]);
    expect(values.size).toBe(1);
    reloaded.acknowledge(request);
    expect(values.size).toBe(0);
  });

  it("drops a definitive denial, without leaking a previous account's selection", async () => {
    const { base, values } = fixture();
    let count = 0;
    const requests: string[] = [];
    const saves = manualPracticeCoordinator({
      ...base,
      send: async (p) => {
        requests.push(p.p_request_id);
        return count++ === 0
          ? { data: null, error: { code: "P0001", message: "OPONEXUS_FREE_DAILY_LIMIT" } }
          : { data: p.p_request_id, error: null };
      },
    });
    await expect(saves.create(request, async () => selection)).rejects.toMatchObject({ code: "P0001" });
    expect(values.size).toBe(0);
    expect(await saves.create(request, async () => selection.slice(0, 1))).toBe(uuid(102));
    expect(await saves.create({ ...request, userId: uuid(3) }, async () => selection.slice(1))).toBe(uuid(103));
    expect(requests).toEqual([uuid(101), uuid(102), uuid(103)]);
  });

  it("does not start a request when filters produce no questions", async () => {
    const { base } = fixture();
    const saves = manualPracticeCoordinator({
      ...base, send: async () => { throw new Error("must not send"); },
    });
    expect(await saves.create(request, async () => null)).toBeNull();
  });
});
