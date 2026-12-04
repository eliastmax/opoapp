// @ts-expect-error bun:test provided by bun runtime
import { describe, expect, it } from "bun:test";
import { AnswerSaveCoordinator } from "../answer-save-coordinator";

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("AnswerSaveCoordinator", () => {
  it("persists the last rapid selection even when the first request is still running", async () => {
    const first = deferred();
    const writes: string[] = [];
    let server = "";
    const coordinator = new AnswerSaveCoordinator<string>(
      async (_id, value) => {
        writes.push(value);
        if (value === "A") await first.promise;
        server = value;
      },
      () => {},
    );
    coordinator.select("answer", "A");
    coordinator.select("answer", "B");
    expect(writes).toEqual(["A"]);
    first.resolve();
    await coordinator.flush();
    expect(writes).toEqual(["A", "B"]);
    expect(server).toBe("B");
  });

  it("waits for the latest intention before finish continues", async () => {
    const pending = deferred();
    let server = "";
    const coordinator = new AnswerSaveCoordinator<string>(
      async (_id, value) => {
        await pending.promise;
        server = value;
      },
      () => {},
    );
    coordinator.select("answer", "B");
    let finished = false;
    const finish = coordinator.flush().then(() => {
      finished = true;
    });
    await Promise.resolve();
    expect(finished).toBe(false);
    pending.resolve();
    await finish;
    expect(server).toBe("B");
    expect(finished).toBe(true);
  });

  it("allows finishing after a newer answer succeeds following a failed save", async () => {
    const changes: string[] = [];
    const c = new AnswerSaveCoordinator<string>(
      async (_id, answer) => {
        changes.push(answer);
        if (answer === "A") throw new Error("offline");
      },
      () => {},
    );
    c.select("question", "A");
    await expect(c.flush()).rejects.toThrow("offline");
    c.select("question", "B");
    await c.flush();
    expect(changes).toEqual(["A", "B"]);
  });

  it("resends the current answer when an earlier write could have succeeded without a response", async () => {
    const changes: string[] = [];
    let saved = "";
    const c = new AnswerSaveCoordinator<string>(
      async (_id, answer) => {
        changes.push(answer);
        saved = answer;
        if (answer === "B") throw new Error("response lost");
      },
      () => {},
    );
    c.select("question", "A");
    await c.flush();
    c.select("question", "B");
    await expect(c.flush()).rejects.toThrow("response lost");
    expect(saved).toBe("B");

    c.select("question", "A");
    await c.flush();
    expect(changes).toEqual(["A", "B", "A"]);
    expect(saved).toBe("A");
  });
});
