// @ts-expect-error bun:test provided by the Bun runtime
import { describe, expect, test } from "bun:test";
import {
  buildPremiumRecap,
  parsePremiumTrialWindow,
  premiumRecapSeenKey,
  premiumRecapWindow,
  type RecapTraining,
} from "../premium-recap";

const trial = { startedAt: "2026-03-26T14:00:00.000Z", expiresAt: "2026-04-02T14:00:00.000Z" };
const at = (value: string) => Date.parse(value);
const final = premiumRecapWindow(trial, at("2026-04-03T00:00Z"))!;

function row(
  n: number,
  when: string,
  aciertos = 1,
  fallos = 1,
  extra: Partial<RecapTraining> = {},
): RecapTraining {
  return {
    id: String(n),
    fecha_inicio: "2026-03-26T14:00Z",
    fecha_finalizacion: when,
    tipo: "nuevas",
    aciertos,
    fallos,
    ...extra,
  };
}

describe("Premium recap", () => {
  test("opens at the last 24h and keeps the original cutoff after expiration", () => {
    expect(premiumRecapWindow(trial, at("2026-04-01T13:59:59.999Z"))).toBeNull();
    expect(premiumRecapWindow(trial, at("2026-04-01T14:00Z"))).toMatchObject({
      partial: true,
      cutoff: at("2026-04-01T14:00Z"),
    });
    expect(premiumRecapWindow(trial, at(trial.expiresAt))).toEqual(final);
    expect(final).toMatchObject({ partial: false, cutoff: at(trial.expiresAt) });
  });

  test("reads a valid server window even after expiration; unavailable and malformed are not shown", () => {
    const data = {
      can_start: false,
      is_active: false,
      started_at: trial.startedAt,
      expires_at: trial.expiresAt,
    };
    expect(parsePremiumTrialWindow([data])).toEqual(trial);
    expect(parsePremiumTrialWindow([{ ...data, expires_at: data.started_at }])).toBeNull();
    expect(parsePremiumTrialWindow([{ ...data, can_start: true }])).toBeNull();
    expect(parsePremiumTrialWindow([{ ...data, started_at: null }])).toBeNull();
    expect(parsePremiumTrialWindow([data, data])).toBeNull();
    expect(premiumRecapSeenKey("a", trial)).not.toBe(premiumRecapSeenKey("b", trial));
  });

  test("reports observed activity across Madrid midnight and summer clock change", () => {
    expect(
      buildPremiumRecap(
        [
          row(1, "2026-03-26T22:59Z"),
          row(2, "2026-03-26T23:00Z", 5, 0),
          row(3, "2026-03-29T22:00Z", 9, 0, { tipo: "simulacro" }),
          row(3, "2026-03-29T22:00Z", 9, 0, { tipo: "simulacro" }),
        ],
        final,
      ),
    ).toEqual({
      answered: 16,
      correct: 15,
      simulations: 1,
      sessions: 3,
      days: [
        { day: "2026-03-26", answers: 2 },
        { day: "2026-03-27", answers: 5 },
        { day: "2026-03-30", answers: 9 },
      ],
    });
  });

  test("excludes pre-trial starts, cutoff and later finals, unanswered and inconsistent rows", () => {
    const data = buildPremiumRecap(
      [
        row(1, "2026-03-27T14:00Z", 4, 1, { fecha_inicio: "2026-03-25T14:00Z" }),
        row(2, trial.expiresAt),
        row(3, "2026-04-03T00:00Z"),
        row(4, "2026-03-28T14:00Z", 0, 0),
        row(5, "invalid"),
        row(6, "2026-03-30T14:00Z", -2, 4),
        row(7, "2026-03-25T18:00Z"),
      ],
      final,
    );
    expect(data).toEqual({ answered: 0, correct: 0, sessions: 0, simulations: 0, days: [] });
  });

  test("partial snapshot includes an answer set completed exactly at query time and nothing later", () => {
    const window = premiumRecapWindow(trial, at("2026-04-01T14:00Z"))!;
    expect(
      buildPremiumRecap([row(1, "2026-04-01T14:00Z"), row(2, "2026-04-01T14:00:01Z")], window)
        .answered,
    ).toBe(2);
  });
});
