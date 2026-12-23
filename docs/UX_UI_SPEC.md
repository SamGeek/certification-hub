# UX/UI Specification

**Project:** Certification Hub  
**Version:** 0.1  
**Status:** Initial draft  
**Reference product:** GH-600 preparation MVP  
**Design approach:** Responsive, accessible, learning-focused SaaS

## 1. UX objectives

- Help a new visitor understand the platform and start practicing quickly.
- Make certification objectives, learning progress and access limits easy to understand.
- Keep the exam experience focused and distraction-free.
- Explain the value of Premium without interrupting learning.
- Provide a simple administration experience for managing learning content.

## 2. Primary user journeys

### Visitor to first practice session
1. Open the landing page.
2. Browse the certification catalogue.
3. Open the GH-600 certification page.
4. Create an account or sign in.
5. Start an available free practice quiz.
6. View the score and explanations.

### Candidate taking a mock exam
1. Open the certification dashboard.
2. Select a mock exam.
3. Review exam instructions and duration.
4. Start the exam.
5. Answer questions and navigate between them.
6. Review unanswered questions.
7. Submit the exam.
8. View the score, explanations and topic-level performance.

### Free user considering Premium
1. Encounter a clearly identified Premium feature or usage limit.
2. See a concise comparison of Free and Premium.
3. Open the checkout flow.
4. Complete payment through the hosted payment provider.
5. Return to the platform with access status refreshed.

### Administrator managing content
1. Sign in with an administrator account.
2. Open the administration area.
3. Select a certification and exam domain.
4. Create or edit questions, answer options and explanations.
5. Preview and validate the content.
6. Publish the approved content.

## 3. Screens for the first Figma prototype

### Public and account screens
- Landing page.
- Certification catalogue.
- Certification detail page.
- Sign-up.
- Sign-in.

### Candidate screens
- Candidate dashboard.
- Practice quiz.
- Mock exam instructions.
- Mock exam session.
- Exam results and answer review.
- Progress history.
- Pricing and plan comparison.
- Account and subscription settings.

### Administration screens
- Admin dashboard.
- Certification list and editor.
- Exam-domain management.
- Question list and editor.
- Question preview and publication status.

## 4. Screen requirements

### Landing page
- Clear value proposition and primary call to action.
- Featured certification(s).
- How the platform works.
- Free versus Premium summary.
- Trust and content-quality messaging.

### Certification catalogue
- Search and filter by provider, topic and level.
- Certification cards with title, short description and access indicator.
- Clear empty and loading states.

### Certification detail
- Certification overview and published exam objectives.
- Available practice modes.
- Free and Premium access indicators.
- Primary action to start practicing.

### Candidate dashboard
- Continue learning action.
- Recent attempts.
- Progress by exam domain.
- Available certifications.
- Clear Premium status, if applicable.

### Quiz and mock exam
- One question presented clearly at a time.
- Visible question progress.
- Clear single-choice or multiple-choice interaction.
- Previous/next navigation where appropriate.
- Save answer state while navigating.
- Timer and submission confirmation for timed exams.
- Keyboard-accessible controls.
- No answer explanations revealed before submission in mock-exam mode.

### Results
- Overall score and completion summary.
- Correct, incorrect and unanswered counts.
- Topic/domain breakdown.
- Review of each question with explanation.
- Suggested next learning action.

### Pricing and checkout
- Simple Free and Premium comparison.
- Transparent price, billing period and renewal terms.
- Hosted payment page; do not collect or store card details directly.
- Clear success, cancellation and payment-error states.

### Administration
- Searchable and filterable content lists.
- Explicit draft, review and published states.
- Preview before publication.
- Destructive actions require confirmation.

## 5. Visual direction

Use a modern, professional learning-platform aesthetic:
- Clean layouts with generous spacing.
- Neutral backgrounds and strong text contrast.
- One primary accent color, chosen during visual exploration.
- Consistent typography and spacing scale.
- Simple icons and restrained use of decorative elements.
- Certification cards and progress visualizations that remain readable on mobile.

Do not imitate Microsoft or GitHub branding in a way that suggests official endorsement. Use product names only to identify certification topics.

## 6. Responsive behavior

Design for:
- Desktop: full dashboard and administration layouts.
- Tablet: adaptive navigation and two-column layouts where useful.
- Mobile: single-column content, compact navigation and touch-friendly controls.

The exam interface must remain usable on narrow screens without horizontal scrolling.

## 7. Accessibility and interaction states

Design for WCAG 2.2 AA as the target:
- Sufficient color contrast.
- Visible keyboard focus.
- Labels and instructions for form controls.
- Do not rely on color alone to communicate status.
- Accessible validation and error messages.

Define states for loading, empty, success, error, disabled, selected, submitted and expired sessions.

## 8. Figma deliverables

Create:
1. A page named **Foundations** for colors, typography, spacing, icons and design tokens.
2. A page named **Components** for buttons, inputs, cards, navigation, badges, quiz controls and feedback states.
3. A page named **Wireframes** for the MVP screens.
4. A page named **Prototype** linking the key user journeys.

Start with low-fidelity wireframes. Validate the structure and journeys before investing in high-fidelity visual design.

## 9. Prototype acceptance criteria

- The visitor can navigate from landing page to GH-600 details.
- A candidate can follow the quiz flow from start to results.
- The Free-to-Premium journey is understandable.
- The administrator can navigate the question-management flow.
- Desktop and mobile layouts are represented.
- Main interaction, loading and error states are documented.

## 10. Open design decisions

- Product name and visual identity.
- Final color palette and typography.
- Navigation structure.
- Exact Free/Premium limits and paywall placement.
- Whether the first prototype uses French, English or both.
