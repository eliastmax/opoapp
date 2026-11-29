// @ts-expect-error bun:test is provided by the Bun test runtime
import { describe, expect, it } from "bun:test";
import { availableOppositions, canEnrollInOpposition } from "../opposition-enrollment";

const auxiliar = {
  id: "aux",
  name: "Auxiliar Administrativo SMS",
  code: "auxiliar-administrativo-sms",
  description: null,
};
const celador = { id: "cel", name: "Celador SMS", code: "celador-sms", description: null };
const another = { id: "future", name: "Otra oposición", code: "future-sms", description: null };

describe("Commercial enrollment", () => {
  it("offers new users Auxiliar only", () => {
    expect(availableOppositions([auxiliar, celador, another], [])).toEqual([
      { ...auxiliar, enrolled: false },
    ]);
    expect(canEnrollInOpposition(celador.code)).toBe(false);
  });

  it("keeps every previously enrolled opposition available for reactivation", () => {
    expect(availableOppositions([auxiliar, celador, another], [celador.id, another.id])).toEqual([
      { ...auxiliar, enrolled: false },
      { ...celador, enrolled: true },
      { ...another, enrolled: true },
    ]);
  });

  it("distinguishes new enrollment from activation and respects the published catalog", () => {
    expect(availableOppositions([auxiliar], [auxiliar.id, celador.id])).toEqual([
      { ...auxiliar, enrolled: true },
    ]);
    expect(availableOppositions([celador], [])).toEqual([]);
  });
});
