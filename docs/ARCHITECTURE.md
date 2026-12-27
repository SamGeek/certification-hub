# Technical Architecture

**Project:** Certification Hub  
**Version:** 0.2  
**Status:** Proposed architecture baseline  
**MVP:** Multi-certification question-bank platform, starting with GH-600

## 1. Architecture goals

- Support multiple certifications from day one without one application per certification.
- Bulk-import PDF question banks without generative-AI processing.
- Enforce free access rules and six-month complete-purchase/preorder entitlements server-side; active purchasers always resolve to the current bank.
- Generate customized PDF exports securely.
- Isolate future AI-generated training and community features.
- Start with a modular monolith to keep MVP complexity manageable.

## 2. Proposed stack

Recommended defaults, subject to validation:
- Frontend: Next.js + TypeScript.
- Backend: NestJS + TypeScript.
- Database: PostgreSQL; ORM/migrations: Prisma.
- Background jobs/cache: Redis + BullMQ.
- PDF parsing: deterministic text-extraction libraries.
- Scanned-page OCR: Azure AI Document Intelligence or equivalent, used only for transcription.
- Private object storage: Azure Blob Storage.
- Payments: Stripe Checkout and signed webhooks.
- Hosting: Azure Container Apps.
- Secrets/observability: Azure Key Vault, Azure Monitor and Application Insights.
- CI/CD/infrastructure: GitHub Actions and Terraform.

No LLM or generative model is part of the imported-question ingestion or publication path.

## 3. Logical architecture

```mermaid
flowchart TD
    U[Candidate / Admin] --> FE[Next.js Web App]
    FE --> API[NestJS Modular API]
    API --> DB[(PostgreSQL)]
    API --> BLOB[Private Blob Storage]
    API --> PAY[Payment Provider]
    PAY --> WH[Verified Webhooks]
    WH --> API
    API --> Q[Redis / BullMQ]
    Q --> IMP[PDF Import Worker]
    IMP --> PARSE[Deterministic PDF Parser]
    IMP --> OCR[OCR transcription]
    PARSE --> REVIEW[Admin Review Queue]
    OCR --> REVIEW
    REVIEW --> DB
    API --> PDF[PDF Export Worker]
    PDF --> BLOB
    API --> MAIL[Email Provider]
```

## 4. Backend modules

Modular monolith with explicit boundaries:
- identity: users, roles and sessions.
- certifications: catalogue, providers, domains, objectives and availability.
- content_packages: imported bank versions, source files and provenance.
- dump_imports: uploads, parsing/OCR jobs, batch review and warnings.
- dump_questions: imported question text, answer options, supplied answers and explanations.
- practice: practice sessions and submitted answers.
- exams: timed mock exams, question selection, timing and scoring.
- progress: attempt history and domain statistics.
- catalog_access: free quotas, complete offers and entitlement checks.
- orders: purchases, preorders, fulfilment, cancellation and refunds.
- payments: checkout sessions and idempotent webhook processing.
- pdf_exports: export configuration, generation, secure delivery and expiry.
- notifications: transactional email and in-app notifications.
- admin: administration and audit views.

Future modules, not implemented in MVP: ai_training and discussions.

## 5. Indicative data model

- Certification: provider, code, name, description, level, status, free_question_quota, complete_price, currency, availability_mode.
- CertificationDomain: certification_id, name, objective reference, display order.
- ContentPackage: certification_id, version, status, source metadata, published_at.
- SourceDocument: package_id, original filename, private blob key, checksum, uploader and upload date.
- ImportBatch: source_document_id, status, parser/OCR version, counts, warnings, validation metadata.
- DumpQuestion: package_id, domain_id, source page, question type, exact extracted text, review status, display order.
- DumpAnswerOption: question_id, option key, exact extracted text, is_correct, display order.
- DumpExplanation: question_id, supplied explanation text and source page.
- UserEntitlement: user_id, certification_id, entitlement type, package/version policy, source order_id, status and granted_at.
- Order: user_id, certification_id, order type (complete purchase or preorder), amount, currency, payment state, fulfilment state and promised delivery window.
- PaymentEvent: provider event id, event type and processing state; unique provider event id for idempotency.
- PracticeSession, ExamSession, UserAnswer and AttemptResult.
- PdfExport: user_id, certification_id, package version, scope, include_answers, include_explanations, blob key, expiry and status.
- AuditEvent: actor, action, entity, timestamp and metadata.

Do not use a shared generic question table for imported and future AI-generated questions. The AI module must have separate entities, APIs and sessions.

## 6. PDF ingestion pipeline

### Upload and extraction
1. Admin selects certification and creates/selects a content package version.
2. API validates file type, size and admin permissions.
3. Store original PDF in a private Blob container; calculate SHA-256 checksum and scan the file.
4. Create an import batch and enqueue processing.
5. Detect selectable-text pages and extract text deterministically.
6. For scanned/image pages, invoke OCR only for transcription.
7. Segment text into questions, options, supplied answers and explanations using deterministic parsing rules/templates.
8. Preserve source page references, exact wording and extraction warnings.
9. Record parser/OCR version and confidence; do not call a generative model to infer, complete, rewrite or author content.

### Current deterministic parser support and limits
- Text is extracted one PDF page at a time; the resulting pages are ordered and parsed as one document so a question can continue across a page boundary. Scanned pages use Tesseract English and French transcription (`eng+fra`).
- Recognized question headers include `Question 7`, `Question: 7`, `Question No. 7`, `Q7`, `Q. 7`, and numbered headings such as `7.` or `7)`. Number-only headings are accepted conservatively: the first numbered heading starts a question, and later ones require a preceding answer/explanation marker or lettered choices. Numeric choice labels are retained and flagged for review.
- Choice labels in lettered or numeric forms, supplied answer markers in English or French, and labeled explanations are retained with multiline text. Only unambiguous answer keys matching extracted choice labels are marked correct.
- Repeated short lines at page edges and recognizable page counters are excluded from parsed question text; original extracted page text remains available in the import review. Introductory text, OCR transcription, numeric labels, uncertain boundaries, missing/ambiguous answer keys, and unsupported interactive layouts require human review.
- Hotspot, drag-and-drop, matching, and ordering layouts are not converted into invented choices or answers. Their recognized source wording remains attached to the candidate question and is explicitly flagged. If a format cannot be segmented reliably, review the stored source pages; parser output is not a substitute for the PDF.
- These rules cover common text-based exam dumps, not arbitrary PDF layouts. Multi-column reading order, tables/figures, unrecognized answer conventions, ambiguous number-only boundaries, and OCR transcription mistakes remain known limits. The parser never generates or rewrites question, choice, answer, or explanation content.

### Review and publication
- Store extracted records as drafts linked to the import batch.
- Admin reviews a bulk preview with source page and warnings.
- Allow targeted correction of extraction/transcription errors and audit each change.
- Missing answer keys, unreadable figures, uncertain structures and unsupported formats require human review.
- Only explicitly approved batches can be published.
- Published packages are immutable; corrections create a new version.

## 7. Access, purchase and preorder model

Each certification has its own free quota and complete-content offer.
- Free access grants the configured free subset. By default this is the first N questions across all PDFs for the certification; admin can override the selection per certification.
- Verified complete purchase grants access to the latest current published bank for six calendar months from payment.
- Publishing a new bank switches all active purchasers to that latest bank; previous banks are not user-selectable.
- Access expires automatically after six months and requires a new purchase.
- Backend checks expiry and access rights for every protected question, practice, exam and PDF request.
- Do not send premium question data to clients without entitlement.

### Paid preorder lifecycle
1. Customer sees price, scope, immediate payment, 3–5 business-day delivery window and cancellation/refund terms.
2. Customer completes hosted checkout.
3. Verified webhook records payment and creates/updates a paid preorder.
4. Admin processes PDF import, validates and publishes the full bank.
5. Publication activates the complete entitlement, marks fulfilment delivered and sends notification.
6. If an order cannot be fulfilled, flag it and inform the customer. Refunds are limited to unfulfillable paid preorders; a successful refund immediately revokes the related complete entitlement. Ordinary completed purchases are non-refundable under the product policy, subject to mandatory consumer law.

Suggested fulfilment states: PREORDERED, PROCESSING, READY, DELIVERED, CANCELLED, REFUNDED. Keep payment state separate from fulfilment state. Use idempotency keys and unique provider event IDs to prevent duplicate orders, entitlements, refunds and notifications. Track and flag overdue delivery commitments.

## 8. PDF export pipeline

- User selects certification, free/complete scope and output options.
- API verifies entitlement before generation.
- Options: include_answers and include_explanations; explanations imply answers.
- Worker reads only authorized published questions and renders the PDF.
- Never generate missing answers or explanations; omit them or mark as not provided.
- Include certification, content version and generation date.
- Store privately and issue short-lived signed download URLs.
- Expire temporary exports according to retention policy and record export metadata.

## 9. Payments and security

- Hosted checkout; do not handle raw card data.
- Verify webhook signatures and process events idempotently.
- Separate payment state from order fulfilment state.
- Enforce all entitlements server-side.
- Keep source PDFs and complete exports private.
- Use short-lived download URLs, upload validation, malware scanning, rate limits and audit logs.
- Protect admin routes with role-based access.
- Store secrets in Key Vault.
- Define backup, retention, privacy and deletion policies.
- Review tax, consumer and refund requirements for target markets before launch.

## 10. Future-phase boundaries

### AI-generated training
Separate module, tables, API endpoints, UI entry point and session types. Label generated content and retain model/version metadata. Never insert it into imported content packages or complete dump PDFs. No LLM dependency in the MVP import pipeline.

### Community discussions
Separate comments and votes attached to a question. Sort by positive vote count with deterministic tie-breaking. Include moderation, reporting, rate limits and anti-abuse controls. Keep comments distinct from official answer keys and explanations.

## 11. Deployment and non-functional requirements

- Local, staging and production environments.
- Frontend, API and background workers deployed separately on Azure Container Apps.
- Managed PostgreSQL and Redis; private Blob containers for source files and exports.
- Terraform-managed infrastructure and GitHub Actions CI/CD.
- Controlled database migrations.
- Monitor import/OCR failures, export failures, payment webhooks, preorder ageing and overdue delivery windows.
- Automated tests for entitlement boundaries, free quota enforcement, parsing, PDF export options, payment webhooks and preorder fulfilment.
- Target WCAG 2.2 AA and responsive desktop/mobile UX.

## 12. Open technical decisions

- Exact PDF parser and OCR provider after reviewing representative source PDFs.
- Supported languages, PDF layouts, file-size/page limits and worker scaling.
- How to handle temporary gaps while a replacement bank is being reviewed/published.
- Email provider and notification guarantees.
- Exact free quotas, prices and preorder refund/escalation rules.
- Authentication provider, Azure region and launch markets.
