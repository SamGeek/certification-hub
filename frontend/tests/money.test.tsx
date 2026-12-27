import assert from "node:assert/strict";
import { test } from "node:test";
import { amountToMinorUnits, minorUnitsToAmount } from "../lib/money";
import { formatQuestionForCopy } from "../app/components/QuestionCopyButton";

test("converts normal euro amounts to integer cents without floating-point rounding", () => {
  assert.equal(amountToMinorUnits("10", "EUR"), "1000");
  assert.equal(amountToMinorUnits("10,00", "EUR"), "1000");
  assert.equal(amountToMinorUnits("0.05", "EUR"), "5");
  assert.equal(minorUnitsToAmount("1000", "EUR"), "10,00");
});

test("rejects malformed, over-precise, and out-of-range monetary amounts", () => {
  assert.equal(amountToMinorUnits("10,001", "EUR"), null);
  assert.equal(amountToMinorUnits("-1", "EUR"), null);
  assert.equal(amountToMinorUnits("92233720368547759", "EUR"), null);
  assert.equal(amountToMinorUnits("10", "not-a-currency"), null);
  assert.equal(minorUnitsToAmount("1000", "not-a-currency"), "");
});

test("question copy contains only question content, choices, correctness, and explanation", () => {
  assert.equal(formatQuestionForCopy({
    questionText: "Choose the supplied answer.",
    answerOptions: [
      { optionKey: "A", optionText: "First", isCorrect: false },
      { optionKey: "B", optionText: "Second", isCorrect: true },
    ],
    explanationText: "The source explains why.",
  }), "Choose the supplied answer.\nA. First\nB. Second (correct)\nExplanation: The source explains why.");
});
