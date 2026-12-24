import { parsePageQuestions } from './question-parser';

describe('parsePageQuestions', () => {
  it('preserves supplied wording, choices, answers and explanations without completing content', () => {
    const questions = parsePageQuestions([
      'Question 7: Which value is exact?',
      'A. First value',
      'B) Second value',
      'Answer: B',
      'Explanation: The supplied note.',
      'Question 8: Select both supplied values.',
      '(A) Alpha',
      '(B) Beta',
      'Answer: A, B',
    ].join('\n'));

    expect(questions).toEqual([
      {
        questionText: 'Which value is exact?',
        questionType: 'SINGLE_CHOICE',
        answerOptions: [
          { optionKey: 'A', optionText: 'First value', isCorrect: false },
          { optionKey: 'B', optionText: 'Second value', isCorrect: true },
        ],
        explanationText: 'The supplied note.',
        warnings: [],
      },
      {
        questionText: 'Select both supplied values.',
        questionType: 'MULTIPLE_CHOICE',
        answerOptions: [
          { optionKey: 'A', optionText: 'Alpha', isCorrect: true },
          { optionKey: 'B', optionText: 'Beta', isCorrect: true },
        ],
        explanationText: null,
        warnings: [],
      },
    ]);
  });

  it('returns no candidates for unnumbered text and flags incomplete extracted questions', () => {
    expect(parsePageQuestions('Unstructured text with no question marker.')).toEqual([]);
    expect(parsePageQuestions('1. Prompt without answer or options')[0].warnings)
      .toEqual(['NO_CHOICE_OPTIONS', 'NO_SUPPLIED_ANSWER']);
  });

  it('flags supplied answer keys that are absent from the source choices', () => {
    const [question] = parsePageQuestions('1. Prompt\nA. Choice\nAnswer: C');
    expect(question.warnings).toContain('ANSWER_KEY_NOT_IN_OPTIONS');
    expect(question.answerOptions[0].isCorrect).toBe(false);
  });

  it('handles wrapped prompts and choices, French labels and explicit numeric answers', () => {
    const [question] = parsePageQuestions([
      'Question #12 — Quel choix',
      'correspond au texte ?',
      '1) Première ligne',
      'suite de la première',
      '2) Deuxième option',
      '3) Troisième option',
      'Réponse correcte : 1 et 3',
      'Explication : Texte fourni',
      'sur deux lignes.',
    ].join('\n'));
    expect(question.questionText).toBe('Quel choix\ncorrespond au texte ?');
    expect(question.answerOptions).toEqual([
      { optionKey: '1', optionText: 'Première ligne\nsuite de la première', isCorrect: true },
      { optionKey: '2', optionText: 'Deuxième option', isCorrect: false },
      { optionKey: '3', optionText: 'Troisième option', isCorrect: true },
    ]);
    expect(question.explanationText).toBe('Texte fourni\nsur deux lignes.');
    expect(question.warnings).toEqual(['NUMERIC_LABELS_REQUIRE_REVIEW']);
  });

  it('accepts varied letter labels and avoids inferring answers from prose', () => {
    const [question] = parsePageQuestions([
      'Q. 3) Choose:',
      'A - Alpha', 'B: Beta', 'C) Gamma', '(D) Delta', 'E. Epsilon', 'F) Phi',
      'Answer: B because it is correct',
    ].join('\n'));
    expect(question.answerOptions).toHaveLength(6);
    expect(question.answerOptions.every((option) => !option.isCorrect)).toBe(true);
    expect(question.warnings).toContain('AMBIGUOUS_SUPPLIED_ANSWER');
  });

  it('warns on conflicting or duplicate labels without guessing', () => {
    const [question] = parsePageQuestions([
      '4. Prompt', 'A. First', 'A. Second', 'Correct answer: A', 'Answer: B',
    ].join('\n'));
    expect(question.warnings).toEqual(expect.arrayContaining(['DUPLICATE_OPTION_LABEL', 'MULTIPLE_ANSWER_MARKERS']));
    expect(question.answerOptions.every((option) => !option.isCorrect)).toBe(true);
  });

  it('warns when text precedes a recognized question', () => {
    const [question] = parsePageQuestions('Unrecognized source text\n5. Prompt\nA. First\nB. Second\nAnswer: A');
    expect(question.warnings).toContain('UNPARSED_SOURCE_TEXT');
  });

  it('handles compact choice markers and explicit answer-is notation', () => {
    const [question] = parsePageQuestions('Question 2\nOption A: First\nB)Second\nCorrect answer is B\nSolution: Provided.');
    expect(question.answerOptions).toEqual([
      { optionKey: 'A', optionText: 'First', isCorrect: false },
      { optionKey: 'B', optionText: 'Second', isCorrect: true },
    ]);
    expect(question.explanationText).toBe('Provided.');
    expect(question.warnings).toEqual([]);
  });

  it('retains non-sequential numeric choices for review', () => {
    const [question] = parsePageQuestions('Question 1: Prompt\n1) First\n3) Third\nAnswer: 1');
    expect(question.answerOptions.map((option) => option.optionKey)).toEqual(['1', '3']);
    expect(question.warnings).toContain('NUMERIC_LABELS_REQUIRE_REVIEW');
  });

  it('does not split decimals or hyphenated words and distinguishes numeric punctuation', () => {
    const questions = parsePageQuestions([
      'Question 1: Compare:',
      '1.5 million items',
      '3-tier architecture',
      'A. A-Team',
      'B. B-tree',
      'Answer: B',
      'Question 2: Numeric choices',
      '1) First',
      '2) Second',
      '3. Next question',
      'A. One',
      'B. Two',
      'Answer: A',
    ].join('\n'));
    expect(questions).toHaveLength(3);
    expect(questions[0].questionText).toBe('Compare:\n1.5 million items\n3-tier architecture');
    expect(questions[1].answerOptions).toHaveLength(2);
    expect(questions[2].questionText).toBe('Next question');
  });
});
