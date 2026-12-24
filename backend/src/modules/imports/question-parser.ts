export type ParsedQuestion = {
  questionText: string;
  questionType: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  answerOptions: Array<{ optionKey: string; optionText: string; isCorrect: boolean }>;
  explanationText: string | null;
  warnings: string[];
};

const questionStart = /^\s*(?:question\s*)?\d{1,4}[).:-]\s*(.*)$/i;
const optionLine = /^\s*(?:\(([A-F])\)|([A-F])[).:])\s+(.+)$/i;
const answerLine = /^\s*(?:correct\s+)?answer\s*[-:]\s*(.+)$/i;
const explanationLine = /^\s*explanation\s*[-:]\s*(.*)$/i;

export function parsePageQuestions(pageText: string): ParsedQuestion[] {
  const lines = pageText.split(/\r?\n/);
  const starts = lines.flatMap((line, index) => questionStart.test(line) ? [index] : []);
  return starts.map((start, index) => {
    const end = starts[index + 1] ?? lines.length;
    const content = lines.slice(start, end);
    const prompt = content[0].replace(questionStart, '$1').trim();
    const answerLineIndex = content.findIndex((line) => answerLine.test(line));
    const explanationLineIndex = content.findIndex((line) => explanationLine.test(line));
    const choiceLines = content.flatMap((line) => {
      const option = line.match(optionLine);
      return option ? [{ key: (option[1] ?? option[2]).toUpperCase(), text: option[3].trim() }] : [];
    });
    const answers = answerLineIndex < 0
      ? []
      : (content[answerLineIndex].match(answerLine)?.[1].match(/\b[A-F]\b/gi) ?? [])
        .map((answer) => answer.toUpperCase());
    const firstOption = content.findIndex((line) => optionLine.test(line));
    const questionText = [
      prompt,
      ...content.slice(1, firstOption < 0 ? content.length : firstOption)
        .filter((line) => !answerLine.test(line) && !explanationLine.test(line))
        .map((line) => line.trim())
        .filter(Boolean),
    ].filter(Boolean).join('\n');
    const explanationText = explanationLineIndex < 0
      ? null
      : content.slice(explanationLineIndex)
        .map((line, offset) => offset === 0 ? line.replace(explanationLine, '$1').trim() : line.trim())
        .filter(Boolean)
        .join('\n') || null;
    const answerOptions = choiceLines.map((option) => ({
      optionKey: option.key,
      optionText: option.text,
      isCorrect: answers.includes(option.key),
    }));
    const warnings: string[] = [];
    if (answerOptions.length === 0) warnings.push('NO_CHOICE_OPTIONS');
    if (answers.length === 0) warnings.push('NO_SUPPLIED_ANSWER');
    if (answers.some((answer) => !choiceLines.some((option) => option.key === answer))) {
      warnings.push('ANSWER_KEY_NOT_IN_OPTIONS');
    }

    return {
      questionText,
      questionType: answers.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
      answerOptions,
      explanationText,
      warnings,
    };
  });
}
