// @ts-expect-error bun:test is provided by the Bun runtime
import { expect, test } from "bun:test";
import { todayRecommendationCopy } from "../today-copy";
import { recommendKnowledge } from "../training-overview";
import type { TestsFirstProgressRow } from "../tests-first-progress";

const row = (state: TestsFirstProgressRow["learner_state"], seen: number) =>
  ({
    topic_number: 14,
    learner_state: state,
    concept_title: "Conocimiento",
    active_primary_question_count: 7,
    distinct_test_questions: seen,
    doubt_answers: 0,
    attention_required: false,
  }) as TestsFirstProgressRow;

test("uses a different message for actual reinforcement and an unevaluated concept", () => {
  const weak = recommendKnowledge([row("needs_reinforcement", 2)])!;
  const explore = recommendKnowledge([row("not_evaluated", 0)])!;
  expect(todayRecommendationCopy(weak.reason, weak.row.topic_number)).toMatchObject({
    id: "today.reinforce", title: "Vamos a por lo que se te resiste.",
  });
  expect(todayRecommendationCopy(explore.reason, explore.row.topic_number)).toEqual({
    id: "today.explore",
    title: "Nos queda terreno por explorar.",
    detail: "Prueba un conocimiento del tema 14 que aún no hemos evaluado.",
  });
  expect(recommendKnowledge([row("mastered", 10)])).toBeNull();
});
