export type ParsedQuestion = {
  questionText: string;
  questionType: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  answerOptions: Array<{ optionKey: string; optionText: string; isCorrect: boolean }>;
  explanationText: string | null;
  warnings: string[];
};

const questionStart = /^\s*(?:(?:question|q)\s*\.?\s*#?\s*(\d{1,4})(?:\s*[).:\-–—]\s*|\s+|$)|(\d{1,4})\s*[).:\-–—](?:\s+|$))(.*)$/i;
const optionLine = /^\s*(?:(?:[Oo]ption|[Cc]hoice)\s+)?(?:\(([A-F1-9])\)|([A-F1-9])\s*[).:-])(?:\s+|(?<=\)))(\S.*)$/;
const answerLine = /^\s*(?:(?:correct|suggested)\s+)?(?:answers?|answer\s+key|réponses?|reponses?)(?:\s+correct(?:e|es)?)?\s*(?:[:\-–—]\s*|\b(?:is|est)\s+)(.*)$/i;
const explanationLine = /^\s*(?:explanations?|rationale|explications?|justification|solution)\s*[:\-–—]\s*(.*)$/i;
const answerKeys = /^\s*\(?[A-F1-9]\)?(?:\s*(?:[,;/&+]|\band\b|\bet\b)\s*\(?[A-F1-9]\)?)*\s*\.?\s*$/i;

type WorkingQuestion = {
  prompt: string[];
  options: Array<{ key: string; lines: string[] }>;
  answers: string[];
  explanation: string[];
  section: 'prompt' | 'option' | 'answer' | 'explanation';
  warnings: string[];
  numericMarker?: string;
};

export function parsePageQuestions(pageText: string): ParsedQuestion[] {
  const parsed: ParsedQuestion[] = [];
  let current: WorkingQuestion | undefined;
  let unparsed = false;

  const finish = () => {
    if (!current) return;
    const item = current;
    const keys = item.options.map((option) => option.key);
    const duplicateKeys = new Set(keys).size !== keys.length;
    const answerText = item.answers.join(' ').trim();
    const supplied = answerText && answerKeys.test(answerText)
      ? answerText.match(/\b[A-F1-9]\b/gi)?.map((key) => key.toUpperCase()) ?? []
      : [];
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
        optionKey: option.key,
        optionText: option.lines.join('\n').trim(),
        isCorrect: safeAnswers.includes(option.key),
      })),
      explanationText: item.explanation.join('\n').trim() || null,
      warnings,
    });
    unparsed = false;
  };

  for (const rawLine of pageText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const question = line.match(questionStart);
    const option = line.match(optionLine);
    const key = (option?.[1] ?? option?.[2])?.toUpperCase();
    const marker = key && /^\d$/.test(key) ? line.match(/\d\s*([).:-])/)?.[1] : undefined;
    const numericOption = Boolean(current && option && key && /^\d$/.test(key)
      && !question?.[1] && current.section !== 'answer' && current.section !== 'explanation'
      && (current.options.length === 0 || current.options.every((choice) => /^\d$/.test(choice.key)))
      && (!current.numericMarker || current.numericMarker === marker)
      && (current.options.length === 0
        ? key === '1'
        : Number(key) > Number(current.options[current.options.length - 1].key)));
    if (question && !numericOption) {
      finish();
      current = { prompt: [question[3].trim()], options: [], answers: [], explanation: [], section: 'prompt', warnings: [] };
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
      current.answers.push(answer[1].trim());
      current.section = 'answer';
    } else if (explanation) {
      current.explanation.push(explanation[1].trim());
      current.section = 'explanation';
    } else if (option && key && current.section !== 'answer' && current.section !== 'explanation') {
      if (/^\d$/.test(key)) current.numericMarker ??= marker;
      current.options.push({ key, lines: [option[3].trim()] });
      current.section = 'option';
    } else if (current.section === 'option') {
      current.options[current.options.length - 1].lines.push(line);
    } else if (current.section === 'answer') {
      current.answers.push(line);
    } else if (current.section === 'explanation') {
      current.explanation.push(line);
    } else {
      current.prompt.push(line);
    }
  }
  finish();
  return parsed;
}
