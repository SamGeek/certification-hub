# UX/UI Specification

**Project:** Certification Hub  
**Version:** 0.2  
**Status:** Updated MVP UX baseline  
**Reference product:** Multi-certification platform, starting with GH-600

## 1. UX objectives

- Help visitors discover certifications and start with free questions.
- Make free quota, complete purchase and preorder status explicit.
- Make PDF export options clear before generation.
- Keep imported questions distinct from future AI-generated practice.
- Make bulk PDF import and review manageable for administrators.

## 2. Primary journeys

### Free practice
1. Browse the certification catalogue.
2. Open a certification and review its free quota and complete-content availability.
3. Sign up/sign in and start a free practice session.
4. View results and permitted answer review.

### Buy complete question bank
1. Open certification details and compare free versus complete access.
2. Start one-time hosted checkout.
3. Complete payment.
4. Return after verified payment and access the complete bank and PDF.

### Paid preorder
1. Open a certification with free questions and complete content marked as preorder.
2. Review scope, price, immediate payment requirement, 3–5 business-day delivery window and cancellation/refund terms.
3. Pay immediately through hosted checkout.
4. See confirmation and PREORDERED status.
5. Track status updates.
6. Receive notification when the complete bank is published and access is activated.

### Download PDF
1. Select certification and free or complete scope.
2. Complete scope is available only when the user has the appropriate entitlement.
3. Choose questions only, questions + answers, or questions + answers + explanations.
4. Preview selection, generate and download.

### Admin imports a question bank
1. Create/select certification and content package.
2. Upload the PDF containing many questions.
3. Review extraction progress, page references, confidence and warnings.
4. Correct extraction structure/transcription errors in bulk.
5. Approve and publish the version.
6. Monitor paid preorders and fulfil them by publishing the complete bank.

## 3. MVP screens

### Public/account
- Landing page and multi-certification catalogue.
- Certification detail with free quota, complete offer and preorder state.
- Sign-up/sign-in.
- Free-versus-complete comparison.
- Hosted checkout handoff and payment result.

### Candidate
- Dashboard, practice quiz, mock exam instructions/session, results and progress history.
- PDF export configuration and download state.
- Purchases, entitlements and preorder status/delivery updates.

### Administration
- Admin dashboard.
- Certification create/edit and domain management.
- PDF upload, import batch list, extraction progress and warnings.
- Bulk extraction review/correction and publication.
- Content version management.
- Orders, preorder queue, fulfilment and refund state.
- User/entitlement lookup.

## 4. Screen requirements

### Catalogue and certification detail
- Search/filter by provider, topic and level.
- Show free question count and complete availability.
- Distinguish available, free-only, complete-for-sale and preorder.
- For preorders, show price, immediate charge, 3–5 business-day delivery window and cancellation/refund terms before checkout.

### Candidate dashboard
- Continue learning, recent attempts and progress by domain.
- Certification access and purchase status.
- Purchase history and preorder status.
- Clear distinction between free and complete entitlements.

### Practice and mock exams
- One question at a time, progress, answer selection and navigation.
- Timer and submission confirmation for timed exams.
- Faithfully present imported wording and answer options.
- Do not reveal explanations during an active mock exam unless configured for practice mode.

### PDF export
- Select free or complete scope; complete requires entitlement.
- Choose one of three formats: questions only; questions + answers; questions + answers + explanations.
- Explain that missing supplied explanations cannot be generated for imported content.
- Show export summary and generation/download/error states.

### Preorder and checkout
- State clearly that payment is taken immediately.
- Display scope, price, delivery window and cancellation/refund terms before payment.
- Confirmation shows order reference and status.
- Candidate area displays processing, ready, delivered, cancelled or refunded updates.

### Administration: import
- Upload one or more PDFs against a selected certification/content version.
- Show filename, checksum, upload date and processing state.
- Show page references, confidence and extraction warnings.
- Allow bulk review and targeted corrections; do not require manual re-entry of every question.
- Require explicit approval before publication.

### Administration: certifications and orders
- Configure free quota, complete price, availability and preorder enablement per certification.
- Filter preorder orders by status and age.
- Show promised delivery window and flag overdue orders.
- Confirm fulfilment and refund actions; retain audit history.

## 5. Future-phase screens (not MVP)

### AI-generated training
Separate entry point and question experience, explicitly labelled AI-generated and never mixed with imported question banks.

### Community discussions
Question-specific comments, upvotes, moderation/reporting and sorting by highest vote count. Official answers/explanations remain visually distinct from community opinions.

## 6. Visual direction and accessibility

- Modern professional learning-platform aesthetic, clean layouts and generous spacing.
- Neutral backgrounds, strong contrast and restrained accent colors.
- Clear status treatments for free, complete, preorder, processing and delivered.
- Do not imitate Microsoft/GitHub branding or imply official endorsement.
- Responsive desktop, tablet and mobile layouts.
- Target WCAG 2.2 AA: keyboard focus, sufficient contrast, labels, accessible errors and no color-only status communication.
- Define loading, empty, success, error, disabled, selected, submitted, payment pending, preorder processing, delivered, cancelled and refunded states.

## 7. Figma deliverables

1. Foundations page for colors, typography, spacing and tokens.
2. Components page for buttons, inputs, cards, navigation, badges and quiz controls.
3. Wireframes page for MVP screens.
4. Prototype page linking key journeys.

Validate structure and journeys before investing in high-fidelity visual design.

## 8. Prototype acceptance criteria

- Visitor understands multiple certifications and each free quota.
- Candidate can practice free questions and take a timed mock exam.
- Free-to-complete purchase is clear.
- Preorder flow clearly states immediate payment and delivery terms.
- Candidate can track preorder status.
- PDF export offers all three content options and respects entitlements.
- Admin can create a certification and import/review/publish a multi-question PDF.
- Desktop and mobile layouts and key error/payment states are represented.
