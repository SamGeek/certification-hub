# Product Specification

**Project:** Certification Hub  
**Version:** 0.1  
**Status:** Initial draft  
**First certification:** GH-600  
**Business model:** Freemium

## 1. Product vision

Build an evolutive SaaS platform that helps professionals prepare for technology certifications through structured practice questions, timed mock exams, detailed explanations and progress tracking.

The first release will validate the product with the GH-600 certification. The initial market positioning is the Microsoft and GitHub certification ecosystem, with Azure as a strategic expansion area.

## 2. Target users

- Candidates preparing for a professional technology certification.
- IT professionals who want to assess and improve their knowledge.
- Administrators and content editors who manage certifications and questions.

## 3. Value proposition

The platform will provide:
- Original practice questions aligned with published exam objectives.
- Explanations that teach the underlying concepts.
- Timed mock exams.
- Personal progress and performance analytics.
- A simple path from free discovery to paid preparation.

The platform must support learning and genuine exam readiness. It must not reproduce confidential exam questions or unauthorized exam dumps.

## 4. Business model

Freemium:

### Free
- Account creation.
- Limited access to practice questions.
- Basic quiz results.
- Preview of available certifications and premium features.

### Premium
- Expanded question bank.
- Full mock exams.
- Detailed explanations.
- Advanced progress tracking.

Pricing, limits and billing periods remain to be validated. Stripe is the preferred payment provider for the first commercial release.

## 5. MVP scope

### Certification catalogue
- Browse and search certifications.
- View certification descriptions and exam objectives.
- Display access level (free or premium).

### Question practice
- Single-choice and multiple-choice questions.
- Question explanations.
- Topic/domain categorization.
- Save answers and calculate results.

### Mock exams
- Timed exam sessions.
- Configurable question sets.
- Automatic scoring.
- Review of answers and explanations after submission.

### Candidate area
- Profile and account settings.
- Attempt history.
- Scores and progress by topic.
- Premium access status.

### Payments and entitlements
- Free and Premium plans.
- Stripe Checkout or an equivalent hosted payment flow.
- Server-side payment verification through webhooks.
- Server-side authorization for premium content.
- Subscription and cancellation handling if recurring billing is enabled.

### Administration
- Create and edit certifications.
- Manage exam domains and questions.
- Manage answer options and explanations.
- Publish, unpublish and review content.
- View basic user and entitlement information.

## 6. Content quality and governance

- Questions must be original and reviewed before publication.
- Each question must be linked to a certification and an exam domain.
- Explanations should cite authoritative learning resources where possible.
- Content must be versioned and periodically reviewed as exam objectives change.
- Do not use leaked, recalled or confidential exam items.

## 7. Product principles

- Mobile-responsive user experience.
- Accessible and clear interface.
- Secure authentication and authorization.
- Premium access enforced by the backend, never only by the frontend.
- Modular data model that supports multiple certification providers.
- Privacy-conscious collection and retention of user data.
- Automated tests for critical user journeys and payment entitlements.

## 8. AI-assisted development

Specialized AI agents may contribute to product analysis, UX/UI, architecture, frontend, backend, testing, security review, documentation and DevOps.

Agents should work from approved specifications and small, verifiable tasks. Use Git branches and pull requests. Require human approval for architecture changes, production deployments, security-sensitive changes and payment-related changes.

Agents must not publish certification content without editorial review.

## 9. Out of scope for the first MVP

- Native mobile applications.
- AI-generated questions published without human review.
- AI tutor or conversational coach.
- Community and social features.
- Advanced gamification.
- Large-scale multi-provider catalogue.

## 10. MVP acceptance criteria

The MVP is ready for a controlled launch when:

- A user can register, sign in and manage their profile.
- The GH-600 certification is available in the catalogue.
- Users can complete practice quizzes and timed mock exams.
- Results, explanations and attempt history are saved.
- Free and Premium permissions are enforced server-side.
- A successful payment activates the correct entitlement through verified payment events.
- Administrators can manage and review certification content.
- Critical flows have automated tests.
- Privacy, security and operational documentation are available.

## 11. Open decisions

- Exact Free and Premium limits.
- One-time purchase, subscription, or both.
- Final technology stack and hosting platform.
- Authentication provider.
- Initial content volume and review process.
- Applicable privacy, tax and consumer requirements for launch markets.
