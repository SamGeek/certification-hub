import { parseDocumentQuestions, parsePageQuestions } from './question-parser';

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


describe('parseDocumentQuestions', () => {
  it('keeps mixed question headings distinct without splitting numeric answer choices', () => {
    const questions = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question No. 7 — Quel nombre est correct ?',
        '1) Première réponse',
        '2) Deuxième réponse',
        'Réponse : 2',
        '8) Which choice is supplied?',
        'A. Exact source label',
        'B. Another source label',
        'Answer: A',
        'Q. 9: Which statement follows?',
        '(A) First',
        '(B) Second',
        'Correct answer: B',
      ].join('\n'),
    }]);

    expect(questions).toHaveLength(3);
    expect(questions.map((question) => question.questionText)).toEqual([
      'Quel nombre est correct ?',
      'Which choice is supplied?',
      'Which statement follows?',
    ]);
    expect(questions[0].answerOptions).toEqual([
      { optionKey: '1', optionText: 'Première réponse', isCorrect: false },
      { optionKey: '2', optionText: 'Deuxième réponse', isCorrect: true },
    ]);
    expect(questions[1].answerOptions[0].isCorrect).toBe(true);
    expect(questions[2].answerOptions[1].isCorrect).toBe(true);
  });

  it('recognizes numbered question headings while keeping numbered choices in their question', () => {
    const questions = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        '1. Which value is exact?',
        '1) First supplied value',
        '2) Second supplied value',
        'Answer: 2',
        '2. Quel choix correspond au texte ?',
        'A. Première option',
        'B. Deuxième option',
        'Réponse correcte : B',
      ].join('\n'),
    }]);

    expect(questions).toHaveLength(2);
    expect(questions[0].questionText).toBe('Which value is exact?');
    expect(questions[0].answerOptions).toEqual([
      { optionKey: '1', optionText: 'First supplied value', isCorrect: false },
      { optionKey: '2', optionText: 'Second supplied value', isCorrect: true },
    ]);
    expect(questions[1].questionText).toBe('Quel choix correspond au texte ?');
    expect(questions[1].answerOptions[1].isCorrect).toBe(true);
  });

  it('recognizes Question: N headers and keeps a question together across PDF pages', () => {
    const questions = parseDocumentQuestions([
      { pageNumber: 4, text: [
        'Question: 7 CertyIQ',
        'Which hook runs after a failed execution?',
        'A. postToolUse',
      ].join('\n') },
      { pageNumber: 5, text: [
        'handles post-tool execution.',
        'B. sessionEnd',
        'C. errorOccurred',
        'D. agentStop',
        'Answer: C',
        'Explanation: The hook receives failure context.',
        'The supplied explanation continues on this page.',
        'Question: 8 CertyIQ',
        'What should you do before a complex refactor?',
        'A. Start with --allow-all',
        'B. Switch to plan mode',
        'Answer: B',
      ].join('\n') },
    ]);

    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({
      questionText: 'Which hook runs after a failed execution?',
      sourcePageStart: 4,
      sourcePageEnd: 5,
      explanationText: 'The hook receives failure context.\nThe supplied explanation continues on this page.',
      answerOptions: [
        { optionKey: 'A', optionText: 'postToolUse\nhandles post-tool execution.', isCorrect: false },
        { optionKey: 'B', optionText: 'sessionEnd', isCorrect: false },
        { optionKey: 'C', optionText: 'errorOccurred', isCorrect: true },
        { optionKey: 'D', optionText: 'agentStop', isCorrect: false },
      ],
    });
    expect(questions[0].answerOptions.find((option) => option.optionKey === 'C')?.isCorrect).toBe(true);
    expect(questions[1]).toMatchObject({
      questionText: 'What should you do before a complex refactor?',
      sourcePageStart: 5,
      sourcePageEnd: 5,
    });
  });

  it('does not absorb the previous answer or explanation into the next question', () => {
    const [first, second] = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question: 6',
        'Which hook handles failures?',
        'A. postToolUse',
        'B. sessionEnd',
        'C. errorOccurred',
        'Answer: C',
        'Explanation: Failure hook.',
        'Question: 7',
        'What is plan mode?',
        'A. Read-only planning',
        'B. Automatic execution',
        'Answer: A',
      ].join('\n'),
    }]);
    expect(first.questionText).toBe('Which hook handles failures?');
    expect(first.explanationText).toBe('Failure hook.');
    expect(second.questionText).toBe('What is plan mode?');
    expect(second.explanationText).toBeNull();
    expect(second.answerOptions[0].isCorrect).toBe(true);
  });

  it('ignores repeated page furniture and page counters but flags unparsed introductory text', () => {
    const questions = parseDocumentQuestions([
      {
        pageNumber: 1,
        text: [
          'CERTIFICATION PRACTICE EXAM',
          'Sample contents supplied by the source.',
          'Question 1: Is the supplied statement true?',
          'A. Yes',
          'B. No',
          'Answer: A',
          'Explanation: The supplied reason starts here.',
          'Page 1 of 2',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        text: [
          'CERTIFICATION PRACTICE EXAM',
          'The supplied explanation continues.',
          'Question 2: Is the next supplied statement true?',
          'A. Yes',
          'B. No',
          'Answer: B',
          'Page 2 of 2',
        ].join('\n'),
      },
    ]);

    expect(questions).toHaveLength(2);
    expect(questions[0].questionText).toBe('Is the supplied statement true?');
    expect(questions[0].explanationText).toBe('The supplied reason starts here.\nThe supplied explanation continues.');
    expect(questions[0].sourcePageEnd).toBe(2);
    expect(questions[0].warnings).toContain('UNPARSED_SOURCE_TEXT');
    expect(questions.every((question) => !question.questionText.includes('CERTIFICATION PRACTICE EXAM'))).toBe(true);
    expect(questions.every((question) => !question.explanationText?.includes('Page '))).toBe(true);
  });

  it('preserves unsupported interactive source wording and flags it for manual review', () => {
    const [question] = parseDocumentQuestions([{
      pageNumber: 3,
      text: [
        'Question 12: Complete the hotspot task.',
        'Select the marked region on the supplied image.',
        'Answer: Refer to the image',
      ].join('\n'),
    }]);

    expect(question.questionText).toBe('Complete the hotspot task.\nSelect the marked region on the supplied image.');
    expect(question.warnings).toEqual(expect.arrayContaining([
      'UNSUPPORTED_INTERACTIVE_QUESTION_FORMAT',
      'NO_CHOICE_OPTIONS',
      'AMBIGUOUS_SUPPLIED_ANSWER',
    ]));
    expect(question.answerOptions).toEqual([]);
  });

  it('flags missing or conflicting answers and retains multiline explanations', () => {
    const [missingAnswer, conflictingAnswers] = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question 1: Which value is stated?',
        'A. Source value',
        'B. Other value',
        'Explanation: The supplied explanation begins.',
        'It continues on this line.',
        'Question 2: Which option is stated?',
        'A. First option',
        'B. Second option',
        'Correct answer: A',
        'Answer: B',
      ].join('\n'),
    }]);

    expect(missingAnswer.warnings).toContain('NO_SUPPLIED_ANSWER');
    expect(missingAnswer.answerOptions.every((option) => !option.isCorrect)).toBe(true);
    expect(missingAnswer.explanationText).toBe('The supplied explanation begins.\nIt continues on this line.');
    expect(conflictingAnswers.warnings).toContain('MULTIPLE_ANSWER_MARKERS');
    expect(conflictingAnswers.answerOptions.every((option) => !option.isCorrect)).toBe(true);
  });

  it('excludes promotional question-like blocks and cover metadata from extraction', () => {
    const questions = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Microsoft',
        '(GH-600)',
        'Developing in Agentic AI Systems',
        'Total: 160 Questions',
        'Link: https://certyiq.com/papers/microsoft/gh-600',
        'Question 1: About CertyIQ',
        'Premium exam material',
        'About CertyIQ',
        'Our team has helped thousands of learners.',
        'Placement statistics and customer testimonials.',
        'Technical support: support@certyiq.com',
        'Visit https://certyiq.com for more information.',
        '1. Which certification is this?',
        'A. Microsoft',
        'B. Other',
        'Answer: A',
      ].join('\n'),
    }]);

    expect(questions).toHaveLength(1);
    expect(questions[0].questionText).toBe('Which certification is this?');
    expect(questions[0].answerOptions[0].optionText).toBe('Microsoft');
  });

  it('excludes promotional blocks with choices or explicit purchase calls to action', () => {
    const questions = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question 1: About CertyIQ',
        'Premium exam material',
        'A. Get premium access',
        'B. Contact sales',
        'Question 2: Get the best brain dumps',
        'Call to action: purchase premium material',
        'Question 3: How should a team handle a call to action in an ad?',
        'A. Track it',
        'B. Ignore it',
        'Answer: A',
      ].join('\n'),
    }]);

    expect(questions).toHaveLength(1);
    expect(questions[0].questionText).toBe('How should a team handle a call to action in an ad?');
  });

  it('preserves legitimate URLs, email addresses, product names and commercial terms throughout questions', () => {
    const questions = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question 1: Which URL should technical support use for the premium exam material?',
        'Visit https://learn.example.test/docs or email team@example.test.',
        'A. https://service.example.test/login',
        'B. support@example.test',
        'Answer: A',
        'Explanation: The URL https://service.example.test/login is the supplied answer.',
        'Question 2: How does Microsoft handle customer testimonials and placement statistics?',
        'A. Microsoft',
        'B. Contact the team',
        'Answer: B',
        'Explanation: Technical support provides the answer.',
        'Question 3: Which product uses the phrase exam dumps?',
        'A. Premium exam material',
        'B. Other product',
        'Answer: A',
      ].join('\n'),
    }]);

    expect(questions.map((question) => question.questionText)).toEqual([
      'Which URL should technical support use for the premium exam material?\nVisit https://learn.example.test/docs or email team@example.test.',
      'How does Microsoft handle customer testimonials and placement statistics?',
      'Which product uses the phrase exam dumps?',
    ]);
    expect(questions[0].answerOptions.map((option) => option.optionText)).toEqual([
      'https://service.example.test/login', 'support@example.test',
    ]);
    expect(questions[0].explanationText).toBe('The URL https://service.example.test/login is the supplied answer.');
    expect(questions[1].answerOptions.map((option) => option.optionText)).toEqual(['Microsoft', 'Contact the team']);
    expect(questions[2].answerOptions[0].optionText).toBe('Premium exam material');
  });

  it('does not drop repeated question headings or repeated answer choices at page edges', () => {
    const questions = parseDocumentQuestions([
      { pageNumber: 1, text: 'Question 1: What is Microsoft?\nA. Product\nB. Other\nAnswer: A' },
      { pageNumber: 2, text: 'Question 2: What is Microsoft?\nA. Product\nB. Other\nAnswer: A' },
    ]);
    expect(questions.map((question) => question.questionText)).toEqual(['What is Microsoft?', 'What is Microsoft?']);
    expect(questions.map((question) => question.answerOptions.map((option) => option.optionText)))
      .toEqual([['Product', 'Other'], ['Product', 'Other']]);
  });

  it('keeps standalone URLs and product names that are part of a question', () => {
    const [question] = parseDocumentQuestions([{
      pageNumber: 1,
      text: [
        'Question 1: Which endpoint and product are configured?',
        'https://certyiq.com/documentation',
        'CertyIQ',
        'A. Configured',
        'B. Not configured',
        'Answer: A',
      ].join('\n'),
    }]);
    expect(question.questionText).toBe(
      'Which endpoint and product are configured?\nhttps://certyiq.com/documentation\nCertyIQ',
    );
    expect(question.answerOptions).toHaveLength(2);
  });

  it('removes dump-site references and repeated promotional headers and footers without losing valid questions', () => {
    const questions = parseDocumentQuestions([
      {
        pageNumber: 1,
        text: [
          'Premium exam material · Certy IQ',
          'Question 1: Which value is supplied?',
          'A. First value',
          'B. Second value',
          'Answer: B',
          'https://certyiq.com/papers/example',
          'Page 1 of 2',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        text: [
          'Premium exam material · Certy IQ',
          'Question 2: Which option is supplied?',
          'A. Alpha',
          'B. Beta',
          'Answer: A',
          'Contact support@certyiq.com',
          'Page 2 of 2',
        ].join('\n'),
      },
    ]);

    expect(questions).toHaveLength(2);
    expect(questions.map((question) => question.questionText)).toEqual([
      'Which value is supplied?',
      'Which option is supplied?',
    ]);
    expect(JSON.stringify(questions)).not.toMatch(/certyiq|premium exam|https?:\/\//i);
  });
});
