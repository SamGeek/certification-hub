# MVP Wireframes — Certification Hub

**Version:** 0.1  
**Status:** Low-fidelity UX draft  
**Reference certification:** GH-600  
**Related documents:** [Product specification](PRODUCT_SPEC.md) · [UX/UI specification](UX_UI_SPEC.md)

## 1. Design assumptions

- First prototype language: English (copy can be localized later).
- Responsive web application; desktop-first for the candidate dashboard and administration, mobile-first constraints for quiz and exam controls.
- Persistent application shell after sign-in: logo, Certifications, Dashboard, Progress, account menu.
- Keep the exam interface distraction-free; never reveal explanations before submission.
- These wireframes define structure and behavior, not final visual styling.

## 2. Candidate dashboard

### Desktop

```text
┌─────────────────────────────────────────────────────────────────────┐
│ LOGO     Certifications   Dashboard   Progress          Account ▾   │
├─────────────────────────────────────────────────────────────────────┤
│ Welcome back, [Candidate]                                           │
│ Continue your GH-600 preparation                                    │
│                                                                     │
│ ┌───────────────────────────────┐  ┌──────────────────────────────┐ │
│ │ CONTINUE LEARNING             │  │ YOUR PROGRESS                │ │
│ │ GH-600 · [last topic]         │  │ Overall progress     [  % ]  │ │
│ │ [Continue practice]           │  │ Domain A             [bar]   │ │
│ └───────────────────────────────┘  │ Domain B             [bar]   │ │
│                                    │ Domain C             [bar]   │ │
│                                    └──────────────────────────────┘ │
│                                                                     │
│ AVAILABLE MODES                                                     │
│ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────────┐ │
│ │ Practice quiz    │ │ Mock exam        │ │ Review mistakes      │ │
│ │ Untimed          │ │ Timed · Premium* │ │ Previous attempts    │ │
│ │ [Start]          │ │ [View details]   │ │ [Review]             │ │
│ └──────────────────┘ └──────────────────┘ └──────────────────────┘ │
│                                                                     │
│ RECENT ATTEMPTS                                                     │
│ Date        Mode             Score          Action                  │
│ [date]      [mode]           [score]        [View results]          │
└─────────────────────────────────────────────────────────────────────┘
```

### Mobile behavior
- Stack progress and learning-mode cards vertically.
- Collapse primary navigation into a menu.
- Keep “Continue practice” prominent near the top.
- Recent attempts become compact list items.

## 3. Practice quiz

```text
┌─────────────────────────────────────────────────────────────────────┐
│ LOGO                                      GH-600 · Practice          │
├─────────────────────────────────────────────────────────────────────┤
│ Question 04 of 20                                  Progress [██░░]   │
│                                                                     │
│ DOMAIN: [Exam domain]                                               │
│                                                                     │
│ [Question text — readable width, clear technical context]           │
│                                                                     │
│ ○  Option A                                                         │
│ ○  Option B                                                         │
│ ○  Option C                                                         │
│ ○  Option D                                                         │
│                                                                     │
│ [Previous]                                      [Check answer]       │
│                                                                     │
│ After answer validation:                                            │
│ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ [Correct / Incorrect]                                            │ │
│ │ Explanation: [teaching-focused explanation]                     │ │
│ │ Reference: [authoritative learning resource]                    │ │
│ └─────────────────────────────────────────────────────────────────┘ │
│                                                   [Next question]   │
└─────────────────────────────────────────────────────────────────────┘
```

Behavior:
- Support single-choice and multiple-choice question types.
- Clearly indicate whether one or several answers are expected.
- In practice mode, show feedback and explanation after answer validation.
- Preserve the selected answer when navigating between questions.
- Provide accessible focus, selected, disabled and validation states.

## 4. Mock exam instructions and session

### Instructions

```text
┌─────────────────────────────────────────────────────────────────────┐
│ GH-600 · Mock exam                                                  │
├─────────────────────────────────────────────────────────────────────┤
│ Before you begin                                                    │
│                                                                     │
│  [N] questions       [Duration]       [Passing score, if defined]   │
│                                                                     │
│ • The timer starts when you begin.                                  │
│ • You can move between questions.                                   │
│ • You can review unanswered questions before submitting.            │
│ • Explanations are available after submission only.                 │
│                                                                     │
│                         [Start mock exam]                            │
└─────────────────────────────────────────────────────────────────────┘
```

### Active exam

```text
┌─────────────────────────────────────────────────────────────────────┐
│ GH-600 MOCK EXAM                     Time remaining  [00:42:18]     │
├─────────────────────────────────────────────────────────────────────┤
│ Question 12 of [N]                                                  │
│                                                                     │
│ [Question text]                                                     │
│                                                                     │
│ □ Option A                                                          │
│ □ Option B                                                          │
│ □ Option C                                                          │
│ □ Option D                                                          │
│                                                                     │
│ [Previous]       [Mark for review]              [Next]              │
│                                                                     │
│ QUESTION NAVIGATION                                                 │
│ [1] [2] [3] [4] [5] ... [N]                                         │
│ Legend: Answered · Unanswered · Marked for review                   │
│                                                                     │
│ [Submit exam]                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

Behavior:
- Autosave answers and remaining time server-side or through a reliable session mechanism.
- Warn before leaving the exam.
- Submission opens a confirmation summary showing unanswered questions.
- Expiration submits the attempt automatically and clearly informs the candidate.
- Do not display correctness or explanations during the exam.

## 5. Results and answer review

```text
┌─────────────────────────────────────────────────────────────────────┐
│ EXAM RESULTS                                                        │
├─────────────────────────────────────────────────────────────────────┤
│                    [Overall score]                                  │
│       [Correct]       [Incorrect]       [Unanswered]                │
│                                                                     │
│ PERFORMANCE BY DOMAIN                                               │
│ [Domain A]                                            [score bar]   │
│ [Domain B]                                            [score bar]   │
│ [Domain C]                                            [score bar]   │
│                                                                     │
│ RECOMMENDED NEXT STEP                                               │
│ [Practice weakest domain]             [Retake exam]                 │
│                                                                     │
│ ANSWER REVIEW                                                       │
│ Q1 · [Correct / Incorrect] · [View explanation]                     │
│ Q2 · [Correct / Incorrect] · [View explanation]                     │
└─────────────────────────────────────────────────────────────────────┘
```

Behavior:
- Show score and counts without relying on color alone.
- Provide domain-level performance and question-by-question explanations.
- Clearly distinguish exam completion from any official certification result.

## 6. Shared components to design

- Header / responsive navigation.
- Primary, secondary and destructive buttons.
- Certification card and learning-mode card.
- Progress bar and domain score indicator.
- Single-choice and multiple-choice answer controls.
- Timer and question navigator.
- Status badges: Free, Premium, Draft, Published, Correct, Incorrect.
- Confirmation dialog, alert, toast and empty state.
- Loading, error, disabled, selected, submitted and expired states.

## 7. Prototype flows

1. Visitor → Certification catalogue → GH-600 detail → Sign up → First practice quiz → Results.
2. Candidate dashboard → Mock exam instructions → Exam session → Submission confirmation → Results → Answer review.
3. Free feature limit → Plan comparison → Hosted checkout hand-off → Return with entitlement status.
4. Admin dashboard → Question list → Question editor → Preview → Review → Publish.

## 8. Validation checklist

- [ ] Candidate can identify the next recommended action immediately.
- [ ] Quiz and exam modes are visually distinct.
- [ ] Exam timer, progress and unanswered questions are always discoverable.
- [ ] Mobile exam controls work without horizontal scrolling.
- [ ] Keyboard focus and screen-reader labels are specified.
- [ ] Free and Premium restrictions are understandable without blocking the learning flow.
- [ ] No confidential or recalled exam questions are used.
