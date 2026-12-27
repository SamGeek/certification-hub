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

const explicitQuestionStart = /^\s*(?:question\s*(?:no\.?\s*)?|q)\s*[:.#-]?\s*#?\s*(\d{1,4})\b(?:\s*[).:\-–—]\s*|\s+|$)(.*)$/i;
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
  const sourceText = [...prompt, ...options.flatMap((option) => [option.key, ...option.lines]), ...answers, ...explanation].join('\n');
  if (/\b(?:HOT\s*SPOT|DRAG\s*(?:AND|&)?\s*DROP|MATCHING|ORDERING)\b/i.test(sourceText)) {
    warnings.push('UNSUPPORTED_INTERACTIVE_QUESTION_FORMAT');
  }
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

function normalizedLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ').toLowerCase();
}

function isEditorialLine(line: string): boolean {
  return /^\s*(?:(?:link|contact)\s*:\s*)?(?:https?:\/\/|www\.)\S*certyiq\.com\S*\s*$/i.test(line)
    || /^\s*contact\s+[\w.+-]+@certyiq\.com\s*$/i.test(line)
    || /^\s*certy\s*iq\s*$/i.test(line);
}

function isEditorialQuestion(lines: Array<{ text: string }>): boolean {
  const text = lines.map(({ text }, index) => {
    if (index !== 0) return text.trim();
    return (text.match(explicitQuestionStart) ?? text.match(numberedQuestionStart))?.[2]?.trim() ?? text.trim();
  });
  return (text.some((line) => /^about\s+certy\s*iq\s*$/i.test(line))
      && text.some((line) => /^premium exam material\s*$/i.test(line)))
    || (text.some((line) => /^(?:get|buy|purchase|download)\b.*\b(?:exam|brain)\s+dumps?\b/i.test(line))
      && text.some((line) => /^call to action\s*:\s*(?:purchase|buy|download|visit)\b/i.test(line)));
}

function isPageCounter(line: string, pageNumber: number, isEdge: boolean): boolean {
  if (/^\s*(?:page|p\.?)\s*\d+(?:\s*(?:of|sur|\/)\s*\d+)?\s*$/i.test(line)) return true;
  return isEdge && /^\s*\d{1,4}\s*$/.test(line) && Number(line.trim()) === pageNumber;
}

function documentLines(pages: SourcePage[]): Array<{ text: string; page: number }> {
  const orderedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const repeatedEdgeLines = new Set<string>();
  const edgeOccurrences = new Map<string, Set<number>>();
  for (const page of orderedPages) {
    const pageLines = page.text.split(/\r?\n/);
    const nonEmptyIndexes = pageLines.flatMap((line, index) => line.trim() ? [index] : []);
    const edgeIndexes = [...nonEmptyIndexes.slice(0, 2), ...nonEmptyIndexes.slice(-2)];
    for (const index of new Set(edgeIndexes)) {
      const line = pageLines[index].trim();
      if (line.length > 120) continue;
      const key = normalizedLine(line);
      if (!key) continue;
      const pageNumbers = edgeOccurrences.get(key) ?? new Set<number>();
      pageNumbers.add(page.pageNumber);
      edgeOccurrences.set(key, pageNumbers);
    }
  }
  for (const [line, pageNumbers] of edgeOccurrences) {
    if (pageNumbers.size > 1) repeatedEdgeLines.add(line);
  }

  const lines: Array<{ text: string; page: number }> = [];
  let inQuestion = false;
  let afterAnswer = false;
  for (const page of orderedPages) {
    const pageLines = page.text.split(/\r?\n/);
    const nonEmptyIndexes = pageLines.flatMap((line, index) => line.trim() ? [index] : []);
    const edgeIndexes = new Set([...nonEmptyIndexes.slice(0, 2), ...nonEmptyIndexes.slice(-2)]);
    for (let index = 0; index < pageLines.length; index += 1) {
      const text = pageLines[index];
      const questionContent = explicitQuestionStart.test(text) || numberedQuestionStart.test(text)
        || optionLine.test(text) || answerLine.test(text) || explanationLine.test(text);
      if (explicitQuestionStart.test(text)
        || (numberedQuestionStart.test(text) && (!inQuestion || afterAnswer))) {
        inQuestion = true;
        afterAnswer = false;
      } else if (answerLine.test(text)) {
        afterAnswer = true;
      } else if (explanationLine.test(text)) {
        afterAnswer = false;
      }
      if ((!questionContent && edgeIndexes.has(index) && repeatedEdgeLines.has(normalizedLine(text)))
        || isPageCounter(text, page.pageNumber, edgeIndexes.has(index))
        || (edgeIndexes.has(index) && (!inQuestion || afterAnswer) && isEditorialLine(text))) continue;
      lines.push({ text, page: page.pageNumber });
    }
    lines.push({ text: '', page: page.pageNumber });
  }
  return lines;
}

function isNumberedQuestionBoundary(
  lines: Array<{ text: string; page: number }>,
  previousStart: number,
  candidateIndex: number,
): boolean {
  const previousLines = lines.slice(previousStart, candidateIndex).map(({ text }) => text);
  if (isEditorialQuestion(lines.slice(previousStart, candidateIndex))) return true;
  if (previousLines.some((line) => answerLine.test(line) || explanationLine.test(line))) return true;
  return previousLines.some((line) => {
    const option = line.match(optionLine);
    const key = (option?.[1] ?? option?.[2])?.toUpperCase();
    return Boolean(key && /^[A-Z]$/.test(key));
  });
}

/** Whole-document segmentation: question blocks remain open across PDF page boundaries. */
export function parseDocumentQuestions(pages: SourcePage[]): ParsedQuestion[] {
  const lines = documentLines(pages);
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (explicitQuestionStart.test(lines[i].text)) {
      starts.push(i);
    } else if (numberedQuestionStart.test(lines[i].text)) {
      const previousStart = starts.at(-1);
      if (previousStart === undefined || isNumberedQuestionBoundary(lines, previousStart, i)) starts.push(i);
    }
  }
  const result: ParsedQuestion[] = [];
  const hasLeadingUnparsedText = starts.length > 0
    && lines.slice(0, starts[0]).some((line) => line.text.trim());
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i], end = starts[i + 1] ?? lines.length;
    const questionLines = lines.slice(start, end);
    if (isEditorialQuestion(questionLines)) continue;
    const header = lines[start].text.match(explicitQuestionStart) ?? lines[start].text.match(numberedQuestionStart);
    const headerText = header?.[2]?.trim();
    const body = [...(headerText && !/^certyiq$/i.test(headerText) ? [headerText] : []), ...lines.slice(start + 1, end).map((line) => line.text)];
    const meaningful = lines.slice(start, end).filter((line) => line.text.trim());
    const parsed = parseQuestionBody(body, meaningful[0]?.page, meaningful[meaningful.length - 1]?.page);
    if (parsed) result.push(parsed);
  }
  if (hasLeadingUnparsedText && result.length) result[0].warnings.push('UNPARSED_SOURCE_TEXT');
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
