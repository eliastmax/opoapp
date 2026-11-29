import type { ActiveOpposition } from "./active-opposition";

// Commercial offer. Existing memberships are independent of this list.
const openEnrollmentCodes = new Set(["auxiliar-administrativo-sms"]);

export function canEnrollInOpposition(code: string) {
  return openEnrollmentCodes.has(code);
}

export function availableOppositions(
  published: ActiveOpposition[],
  membershipIds: readonly string[],
) {
  const enrolled = new Set(membershipIds);
  return published
    .filter((opposition) => enrolled.has(opposition.id) || canEnrollInOpposition(opposition.code))
    .map((opposition) => ({ ...opposition, enrolled: enrolled.has(opposition.id) }));
}
