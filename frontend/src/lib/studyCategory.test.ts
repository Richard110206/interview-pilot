import { describe, expect, it } from "vitest";
import { studyCategory } from "./studyCategory";
describe("review groups", () => {
  it("keeps unanswered, wrong, weak and mastered disjoint at score boundaries", () => {
    expect([null,0,59,60,74,75,100].map(studyCategory)).toEqual(["unanswered","wrong","wrong","weak","weak","mastered","mastered"]);
  });
});
