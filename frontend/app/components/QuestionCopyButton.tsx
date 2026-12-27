"use client";

import { useState } from "react";

export type CopyQuestionContent = {
  questionText: string;
  answerOptions: Array<{ optionKey?: string | null; optionText: string; isCorrect?: boolean | null }>;
  explanationText: string | null;
};

export function formatQuestionForCopy(question: CopyQuestionContent): string {
  const lines = [question.questionText];
  for (const [index, option] of question.answerOptions.entries()) {
    const key = option.optionKey || String.fromCharCode(65 + index);
    lines.push(`${key}. ${option.optionText}${option.isCorrect ? " (correct)" : ""}`);
  }
  if (question.explanationText) lines.push(`Explanation: ${question.explanationText}`);
  return lines.join("\n");
}

export function QuestionCopyButton({ question }: { question: CopyQuestionContent }) {
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatQuestionForCopy(question));
      setStatus("Copié");
    } catch {
      setStatus("Copie impossible");
    }
  }

  return (
    <span className="question-copy">
      <button type="button" className="button-secondary" onClick={() => void copy()}>Copier</button>
      {status && <span role="status">{status}</span>}
    </span>
  );
}
