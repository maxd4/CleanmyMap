import { describe, expect, it } from "vitest";

import {
  QUIZ_SCHOOL_KIT_BANK,
  QUIZ_SCHOOL_KIT_STEPS,
  QUIZ_SCHOOL_STUDENT_SHEET,
  QUIZ_SCHOOL_TEACHER_GUIDE,
  groupQuizSchoolKitQuestionsByTrack,
  getQuizSchoolKitSupport,
} from "./quiz-school-kit";
import { getWastePedagogicalProjection } from "@/lib/waste";

describe("school/quiz-school-kit", () => {
  it("keeps a compact starter bank of twenty questions", () => {
    expect(QUIZ_SCHOOL_KIT_BANK).toHaveLength(20);
    expect(QUIZ_SCHOOL_KIT_STEPS).toHaveLength(4);
    expect(QUIZ_SCHOOL_TEACHER_GUIDE).toHaveLength(6);
    expect(QUIZ_SCHOOL_STUDENT_SHEET).toHaveLength(4);

    const grouped = groupQuizSchoolKitQuestionsByTrack(QUIZ_SCHOOL_KIT_BANK);

    expect(grouped["debat-classe"]).toHaveLength(5);
    expect(grouped["mission-terrain"]).toHaveLength(5);
    expect(grouped["ordres-de-grandeur"]).toHaveLength(5);
    expect(grouped["gestes-du-quotidien"]).toHaveLength(5);
    expect(QUIZ_SCHOOL_KIT_BANK.every((question) => question.takeaway.trim().length > 0)).toBe(true);
    expect(
      QUIZ_SCHOOL_KIT_BANK.some((question) => question.status?.kind === "needsReview"),
    ).toBe(true);
  });

  it("provides equivalent teacher, student and facilitation support in both locales", () => {
    const fr = getQuizSchoolKitSupport("fr");
    const en = getQuizSchoolKitSupport("en");
    expect(fr.teacher).toBe(QUIZ_SCHOOL_TEACHER_GUIDE);
    expect(fr.student).toBe(QUIZ_SCHOOL_STUDENT_SHEET);
    expect(fr.steps).toBe(QUIZ_SCHOOL_KIT_STEPS);
    expect(en.teacher).toHaveLength(fr.teacher.length);
    expect(en.student).toHaveLength(fr.student.length);
    expect(en.steps).toHaveLength(fr.steps.length);
    expect(en.student[0]).toBe("What I learned today.");
  });

  it("derives the syringe safety explanation from the canonical Waste projection", () => {
    const syringeQuestion = QUIZ_SCHOOL_KIT_BANK.find((question) => question.id === "ter-1");
    const sharps = getWastePedagogicalProjection("sharps", "fr");

    expect(syringeQuestion?.explanation).toContain(sharps.pickupLabel);
    expect(syringeQuestion?.explanation).toContain(sharps.instructions[0]);
    expect(syringeQuestion?.explanation).toContain(sharps.prohibitions[0]);
  });
});
