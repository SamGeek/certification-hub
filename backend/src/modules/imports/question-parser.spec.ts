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
});
