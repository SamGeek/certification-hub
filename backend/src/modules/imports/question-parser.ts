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
const optionLine = /^\s*(?:(?:option|choice)\s+)?(?:\(([A-Z1-9])\)|([A-Z1-9])\s*[).:-])(?:\s+|(?<=\)))(\S.*)$/i;
const answerLine = /^\s*(?:(?:correct|suggested)\s+)?(?:answers?|answer\s+key|réponses?|reponses?)(?:\s+correct(?:e|es)?)?\s*(?:[:\-–—]\s*|\b(?:is|est)\s+)(.*)$/i;
const explanationLine = /^\s*(?:explanations?|rationale|explications?|justification|solution)\s*[:\-–—]\s*(.*)$/i;
const answerKeys = /^\s*\(?[A-Z1-9]\)?(?:\s*(?:[,;/&+]|and\b|et\b)\s*\(?[A-Z1-9]\)?)*\s*\.?\s*$/i;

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
    ? answerText.match(/\b[A-Z1-9]\b/gi)?.map((item) => item.toUpperCase()) ?? []
    : [];
  if (!options.length) warnings.push('NO_CHOICE_OPTIONS');
  if (/\b(?:HOTSPOT|DRAG\s+DROP|MATCHING|ORDERING)\b/i.test(questionText)) warnings.push('UNSUPPORTED_INTERACTIVE_QUESTION_FORMAT');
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
    const headerText = header?.[2]?.trim();
    const body = [...(headerText && !/^certyiq$/i.test(headerText) ? [headerText] : []), ...lines.slice(start + 1, end).map((line) => line.text)];
    const meaningful = lines.slice(start, end).filter((line) => line.text.trim());
    const parsed = parseQuestionBody(body, meaningful[0]?.page, meaningful[meaningful.length - 1]?.page);
    if (parsed) result.push(parsed);
  }
  return result;
}


/** Legacy single-page parser retained for compatibility with existing imports/tests. */
export function parsePageQuestions(pageText: string): ParsedQuestion[] {
  const parsed: ParsedQuestion[] = [];
  let unparsed = false;
  let current: {
    prompt: string[]; options: Array<{ key: string; lines: string[] }>;
    answers: string[]; explanation: string[];
    section: 'prompt' | 'option' | 'answer' | 'explanation';
    warnings: string[]; numericMarker?: string;
  } | undefined;

  const finish = () => {
    if (!current) return;
    const item = current;
    const keys = item.options.map((option) => option.key);
    const duplicateKeys = new Set(keys).size !== keys.length;
    const answerText = item.answers.join(' ').trim();
    const supplied = answerText && answerKeys.test(answerText)
      ? answerText.match(/\b[A-Z1-9]\b/gi)?.map((key) => key.toUpperCase()) ?? [] : [];
    const warnings = [...item.warnings];
    if (!item.options.length) warnings.push('NO_CHOICE_OPTIONS');
    if (!answerText) warnings.push('NO_SUPPLIED_ANSWER');
    else if (!supplied.length) warnings.push('AMBIGUOUS_SUPPLIED_ANSWER');
    if (duplicateKeys) warnings.push('DUPLICATE_OPTION_LABEL');
    if (keys.some((key) => /^\d$/.test(key))) warnings.push('NUMERIC_LABELS_REQUIRE_REVIEW');
    if (supplied.some((key) => !keys.includes(key))) warnings.push('ANSWER_KEY_NOT_IN_OPTIONS');
    if (unparsed) warnings.push('UNPARSED_SOURCE_TEXT');
    const safeAnswers = duplicateKeys || item.warnings.includes('MULTIPLE_ANSWER_MARKERS')
      || supplied.some((key) => !keys.includes(key)) ? [] : supplied;
    parsed.push({
      questionText: item.prompt.join('\n').trim(),
      questionType: safeAnswers.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
      answerOptions: item.options.map((option) => ({
        optionKey: option.key, optionText: option.lines.join('\n').trim(), isCorrect: safeAnswers.includes(option.key),
      })),
      explanationText: item.explanation.join('\n').trim() || null,
      warnings: [...new Set(warnings)],
    });
    unparsed = false;
  };

  const lines = pageText.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    const explicit = line.match(explicitQuestionStart);
    const numbered = line.match(numberedQuestionStart);
    const option = line.match(optionLine);
    const key = (option?.[1] ?? option?.[2])?.toUpperCase();
    const marker = key && /^\d$/.test(key) ? line.match(/\d\s*([).:-])/)?.[1] : undefined;
    const numericOption = Boolean(current && option && key && /^\d$/.test(key)
      && !explicit && current.section !== 'answer' && current.section !== 'explanation'
      && (current.options.length === 0 || current.options.every((choice) => /^\d$/.test(choice.key)))
      && (!current.numericMarker || current.numericMarker === marker)
      && (current.options.length === 0 ? key === '1' : Number(key) > Number(current.options[current.options.length - 1].key)));
    if ((explicit || numbered) && !numericOption) {
      finish();
      const prompt = explicit?.[2] ?? numbered?.[2] ?? '';
      current = { prompt: prompt && !/^certyiq$/i.test(prompt.trim()) ? [prompt.trim()] : [],
        options: [], answers: [], explanation: [], section: 'prompt', warnings: [] };
      continue;
    }
    if (!current) {
      unparsed = true;
      continue;
    }
    const answer = line.match(answerLine);
    const explanation = line.match(explanationLine);
    if (answer) {
      if (current.answers.length) current.warnings.push('MULTIPLE_ANSWER_MARKERS');
      current.answers.push(answer[1].trim()); current.section = 'answer';
    } else if (explanation) {
      current.explanation.push(explanation[1].trim()); current.section = 'explanation';
    } else if (option && key && current.section !== 'answer' && current.section !== 'explanation') {
      if (/^\d$/.test(key)) current.numericMarker ??= marker;
      current.options.push({ key, lines: [option[3].trim()] }); current.section = 'option';
    } else if (current.section === 'option') current.options[current.options.length - 1].lines.push(line);
    else if (current.section === 'answer') current.answers.push(line);
    else if (current.section === 'explanation') current.explanation.push(line);
    else current.prompt.push(line);
  }
  finish();
  return parsed;
}
