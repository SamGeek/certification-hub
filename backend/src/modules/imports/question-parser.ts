export type ParsedQuestion = {
  questionText: string;
  questionType: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  answerOptions: Array<{ optionKey: string; optionText: string; isCorrect: boolean }>;
  explanationText: string | null;
  warnings: string[];
  sourcePageStart?: number;
  sourcePageEnd?: number;
};
export type SourcePage = { pageNumber: number; text: string };

const explicitQuestionStart = /^\s*(?:question|q)\s*[:.#-]?\s*#?\s*(\d{1,4})\b(?:\s*[).:\-–—]\s*|\s+|$)(.*)$/i;
const numberedQuestionStart = /^\s*(\d{1,4})\s*[).:\-–—](?:\s+|$)(.*)$/;
const optionLine = /^\s*(?:(?:option|choice)\s+)?(?:\(([A-F1-9])\)|([A-F1-9])\s*[).:\-])(?:\s+|(?<=\)))(\S.*)$/i;
const answerLine = /^\s*(?:(?:correct|suggested)\s+)?(?:answers?|answer\s+key|réponses?|reponses?)(?:\s+correct(?:e|es)?)?\s*(?:[:\-–—]\s*|\b(?:is|est)\s+)(.*)$/i;
const explanationLine = /^\s*(?:explanations?|rationale|explications?|justification|solution)\s*[:\-–—]\s*(.*)$/i;
const answerKeys = /^\s*\(?[A-F1-9]\)?(?:\s*(?:[,;/&+]|and\b|et\b)\s*\(?[A-F1-9]\)?)*\s*\.?\s*$/i;

function parseQuestionBody(lines: string[], sourcePageStart?: number, sourcePageEnd?: number): ParsedQuestion | null {
  const prompt: string[] = [];
  const options: Array<{ key: string; lines: string[] }> = [];
  const answers: string[] = [];
  const explanation: string[] = [];
  const warnings: string[] = [];
  let section: 'prompt' | 'option' | 'answer' | 'explanation' = 'prompt';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const answer = line.match(answerLine);
    const rationale = line.match(explanationLine);
    const option = line.match(optionLine);
    const key = (option?.[1] ?? option?.[2])?.toUpperCase();
    if (answer) {
      if (answers.length) warnings.push('MULTIPLE_ANSWER_MARKERS');
      answers.push(answer[1].trim());
      section = 'answer';
    } else if (rationale) {
      explanation.push(rationale[1].trim());
      section = 'explanation';
    } else if (option && key && section !== 'answer' && section !== 'explanation') {
      options.push({ key, lines: [option[3].trim()] });
      section = 'option';
    } else if (section === 'option') {
      options[options.length - 1].lines.push(line);
    } else if (section === 'answer') {
      answers.push(line);
    } else if (section === 'explanation') {
      explanation.push(line);
    } else {
      prompt.push(line);
    }
  }

  const questionText = prompt.join('\n').trim();
  if (!questionText && !options.length && !answers.length && !explanation.length) return null;
  const keys = options.map((item) => item.key);
  const duplicateKeys = new Set(keys).size !== keys.length;
  const answerText = answers.join(' ').trim();
  const supplied = answerText && answerKeys.test(answerText)
    ? answerText.match(/\b[A-F1-9]\b/gi)?.map((item) => item.toUpperCase()) ?? []
    : [];
  if (!options.length) warnings.push('NO_CHOICE_OPTIONS');
  if (!answerText) warnings.push('NO_SUPPLIED_ANSWER');
  else if (!supplied.length) warnings.push('AMBIGUOUS_SUPPLIED_ANSWER');
  if (duplicateKeys) warnings.push('DUPLICATE_OPTION_LABEL');
  if (keys.some((item) => /^\d$/.test(item))) warnings.push('NUMERIC_LABELS_REQUIRE_REVIEW');
  if (supplied.some((item) => !keys.includes(item))) warnings.push('ANSWER_KEY_NOT_IN_OPTIONS');
  const safeAnswers = duplicateKeys || warnings.includes('MULTIPLE_ANSWER_MARKERS')
    || supplied.some((item) => !keys.includes(item)) ? [] : supplied;

  return {
    questionText,
    questionType: safeAnswers.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
    answerOptions: options.map((item) => ({
      optionKey: item.key, optionText: item.lines.join('\n').trim(), isCorrect: safeAnswers.includes(item.key),
    })),
    explanationText: explanation.join('\n').trim() || null,
    warnings: [...new Set(warnings)],
    sourcePageStart,
    sourcePageEnd,
  };
}

/** Whole-document segmentation: question blocks remain open across PDF page boundaries. */
export function parseDocumentQuestions(pages: SourcePage[]): ParsedQuestion[] {
  const lines: Array<{ text: string; page: number }> = [];
  for (const page of [...pages].sort((a, b) => a.pageNumber - b.pageNumber)) {
    for (const text of page.text.split(/\r?\n/)) lines.push({ text, page: page.pageNumber });
    lines.push({ text: '', page: page.pageNumber });
  }
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (explicitQuestionStart.test(lines[i].text)) starts.push(i);
  }
  // Conservative fallback for documents that use only "1.", "2)" style headings.
  if (!starts.length) {
    for (let i = 0; i < lines.length; i += 1) {
      if (numberedQuestionStart.test(lines[i].text)) starts.push(i);
    }
  }
  const result: ParsedQuestion[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i], end = starts[i + 1] ?? lines.length;
    const header = lines[start].text.match(explicitQuestionStart) ?? lines[start].text.match(numberedQuestionStart);
    const body = [...(header?.[2] ? [header[2]] : []), ...lines.slice(start + 1, end).map((line) => line.text)];
    const meaningful = lines.slice(start, end).filter((line) => line.text.trim());
    const parsed = parseQuestionBody(body, meaningful[0]?.page, meaningful[meaningful.length - 1]?.page);
    if (parsed) result.push(parsed);
  }
  return result;
}

/** Legacy single-page entry point retained for existing callers and unit tests. */
export function parsePageQuestions(pageText: string): ParsedQuestion[] {
  return parseDocumentQuestions([{ pageNumber: 1, text: pageText }]);
}
