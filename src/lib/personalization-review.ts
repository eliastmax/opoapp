import type { TopicAssessmentValue } from "./preparation-profile";

export const personalizationReviewEnabled =
  import.meta.env?.VITE_OPONEXUS_PERSONALIZATION_REVIEW === "enabled";

export const TOPIC_REPORT_OPTIONS = [
  { value: 0, label: "Todavía no lo he estudiado" },
  { value: 25, label: "Lo estoy estudiando" },
  { value: 50, label: "Lo he estudiado, pero necesito repasarlo" },
  { value: 75, label: "Lo llevo bastante bien" },
] as const;

export function reportedValue(value: TopicAssessmentValue | undefined) {
  return value === 100 ? 75 : value;
}

export function previewTopicReport(
  topics: readonly { id: string }[],
  assessments: Record<string, TopicAssessmentValue>,
  cursor?: string | null,
) {
  const hasValue = (id: string) => assessments[id] != null;
  const marked = topics.filter(({ id }) => hasValue(id)).length;
  const selected =
    topics.find(({ id }) => id === cursor) ?? topics.find(({ id }) => !hasValue(id)) ?? topics[0];
  return { marked, selected };
}
