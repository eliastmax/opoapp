// @ts-expect-error bun:test is provided by the Bun runtime
import { expect, test } from "bun:test";
import { previewTopicReport, reportedValue } from "../personalization-review";

const topics = ["one", "two", "three"].map((id) => ({ id }));

test("treats zero as a saved answer, but never maps skipping to a mastery result", () => {
  expect(previewTopicReport(topics, { one: 0, two: null })).toEqual({
    marked: 1,
    selected: { id: "two" },
  });
});

test("resumes a valid cursor, ignores unrelated assessments and keeps a legacy highest value visible", () => {
  expect(previewTopicReport(topics, { another: 100 }, "three")).toEqual({
    marked: 0,
    selected: { id: "three" },
  });
  expect(previewTopicReport([], {}, "one")).toEqual({ marked: 0, selected: undefined });
  expect(reportedValue(100)).toBe(75);
  expect(reportedValue(0)).toBe(0);
});
