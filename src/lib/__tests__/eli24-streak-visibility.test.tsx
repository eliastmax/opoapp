// @ts-expect-error bun:test provided by bun runtime
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Streak } from "@/components/training-visuals";
import { trainingActivity } from "@/lib/training-overview";

const now = new Date("2026-12-04T10:00:00Z");
const asMarkup = (activity: ReturnType<typeof trainingActivity>) =>
  renderToStaticMarkup(<Streak days={activity.streak} />);

describe("weekly training streak badge", () => {
  it("omits a badge for a learner without completed tests", () => {
    expect(asMarkup(trainingActivity([], now))).toBe("");
  });

  it("omits a previous streak if the learner has not completed a recent test", () => {
    expect(asMarkup(trainingActivity([
      { id: "fixture-old", aciertos: 2, fallos: 0, fecha_finalizacion: "2026-12-01T10:00:00Z" },
    ], now))).toBe("");
  });

  it("keeps the existing singular and plural for observed days", () => {
    const today = { id: "fixture-today", aciertos: 4, fallos: 1, fecha_finalizacion: "2026-12-04T09:00:00Z" };
    const yesterday = { id: "fixture-yesterday", aciertos: 3, fallos: 0, fecha_finalizacion: "2026-12-03T11:00:00Z" };
    expect(asMarkup(trainingActivity([today], now))).toContain("1 día de racha");
    expect(asMarkup(trainingActivity([today, yesterday], now))).toContain("2 días de racha");
  });
});
