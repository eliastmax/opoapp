import type { ActiveOpposition } from "./active-opposition";

type PublishedOpposition = ActiveOpposition & { enrollment_open: boolean };

export function availableOppositions(
  published: PublishedOpposition[],
  membershipIds: readonly string[],
) {
  const enrolled = new Set(membershipIds);
  return published
    .filter((opposition) => enrolled.has(opposition.id) || opposition.enrollment_open)
    .map((opposition) => ({ ...opposition, enrolled: enrolled.has(opposition.id) }));
}
