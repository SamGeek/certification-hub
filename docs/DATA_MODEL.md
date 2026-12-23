# Data Model — Certification Hub

**Version:** 0.1  
**Status:** Proposed MVP relational model  
**Database:** PostgreSQL

## 1. Principles

- Multi-certification: no certification-specific hardcoding.
- Imported question banks are isolated from future AI-generated content.
- Source PDFs and published content packages are versioned and traceable.
- Free access is configured per certification; complete access requires a verified purchase or fulfilled preorder.
- Payment state and preorder fulfilment state are separate.
- Only reviewed and explicitly published content is visible to candidates.
- Store timestamps in UTC using timestamptz.
- Store money as integer minor units plus ISO currency code, never floating point.
- Use UUID primary keys, foreign keys, constraints and audit events.

## 2. Identity and roles

### users
- id UUID PK
- email CITEXT UNIQUE NOT NULL
- password_hash TEXT NULL (only if local authentication is used)
- display_name TEXT
- status: ACTIVE, SUSPENDED, PENDING_VERIFICATION, DELETED
- email_verified_at, created_at, updated_at

### roles
- id UUID PK
- code UNIQUE: USER, CONTENT_EDITOR, ADMIN
- name TEXT

### user_roles
- user_id FK users
- role_id FK roles
- composite PK (user_id, role_id)

If authentication is delegated to an identity provider, do not store passwords. Keep application roles locally.

## 3. Certification catalogue

### certification_providers
- id UUID PK
- code TEXT UNIQUE
- name TEXT
- website_url TEXT NULL
- created_at, updated_at

### certifications
- id UUID PK
- provider_id FK certification_providers
- code TEXT NOT NULL
- slug TEXT UNIQUE NOT NULL
- name TEXT NOT NULL
- description TEXT
- level TEXT NULL
- status: DRAFT, PUBLISHED, ARCHIVED
- free_question_quota INTEGER NOT NULL CHECK >= 0
- complete_price_minor BIGINT NULL CHECK >= 0
- currency CHAR(3) NULL
- availability_mode: FREE_ONLY, COMPLETE_FOR_SALE, PREORDER, COMPLETE_AVAILABLE
- published_at, created_at, updated_at
- UNIQUE (provider_id, code)
- If price is set, currency is required.

### certification_domains
- id UUID PK
- certification_id FK certifications
- code TEXT NULL
- name TEXT NOT NULL
- description TEXT NULL
- objective_reference TEXT NULL
- display_order INTEGER DEFAULT 0
- created_at, updated_at

## 4. Imported content and provenance

### content_packages
A versioned snapshot of a certification's imported question bank.
- id UUID PK
- certification_id FK certifications
- version_label TEXT NOT NULL
- status: DRAFT, IMPORTING, IN_REVIEW, APPROVED, PUBLISHED, SUPERSEDED, REJECTED
- source_summary TEXT NULL
- created_by FK users
- approved_by FK users NULL
- published_by FK users NULL
- created_at, approved_at, published_at
- UNIQUE (certification_id, version_label)
- Enforce at most one current published package per certification.

### source_documents
- id UUID PK
- content_package_id FK content_packages
- original_filename TEXT NOT NULL
- blob_key TEXT UNIQUE NOT NULL
- mime_type TEXT NOT NULL
- size_bytes BIGINT CHECK > 0
- sha256 CHAR(64) NOT NULL
- uploaded_by FK users
- uploaded_at TIMESTAMPTZ
- malware_scan_status: PENDING, CLEAN, REJECTED, ERROR
- UNIQUE (content_package_id, sha256)

### import_batches
- id UUID PK
- source_document_id FK source_documents
- status: QUEUED, PROCESSING, IN_REVIEW, APPROVED, PUBLISHED, FAILED, CANCELLED
- parser_name, parser_version
- ocr_provider, ocr_version NULL
- pages_total, questions_detected, questions_accepted, warnings_count
- error_summary TEXT NULL
- started_at, completed_at, validated_at
- validated_by FK users NULL
- created_at

### import_page_results
- id UUID PK
- import_batch_id FK import_batches
- page_number INTEGER CHECK > 0
- extraction_method: PDF_TEXT, OCR, MIXED, FAILED
- confidence NUMERIC(5,4) CHECK between 0 and 1
- status: OK, WARNING, FAILED, NEEDS_REVIEW
- warning_codes JSONB DEFAULT []
- UNIQUE (import_batch_id, page_number)

## 5. Imported question bank

### dump_questions
- id UUID PK
- content_package_id FK content_packages
- domain_id FK certification_domains NULL
- import_batch_id FK import_batches
- source_page_start, source_page_end INTEGER NULL
- source_question_reference TEXT NULL
- question_type: SINGLE_CHOICE, MULTIPLE_CHOICE, TRUE_FALSE, ORDERING, OTHER
- question_text TEXT NOT NULL
- display_order INTEGER NOT NULL
- review_status: DRAFT, NEEDS_REVIEW, APPROVED, REJECTED
- is_published BOOLEAN DEFAULT FALSE
- created_at, updated_at
- UNIQUE (content_package_id, display_order)
- Indexes: (content_package_id, is_published, display_order), (import_batch_id, review_status)

### dump_answer_options
- id UUID PK
- question_id FK dump_questions
- option_key TEXT NULL
- option_text TEXT NOT NULL
- is_correct BOOLEAN NULL while extraction is incomplete
- display_order INTEGER NOT NULL
- UNIQUE (question_id, display_order)

### dump_explanations
- id UUID PK
- question_id FK dump_questions UNIQUE
- explanation_text TEXT NOT NULL
- source_page_start, source_page_end INTEGER NULL
- created_at, updated_at

Only explanations present in the supplied source or explicitly entered and approved by an editor may be stored. Do not generate missing explanations in the MVP.

### import_warnings
- id UUID PK
- import_batch_id FK import_batches
- question_id FK dump_questions NULL
- page_number INTEGER NULL
- severity: INFO, WARNING, ERROR
- code, message TEXT
- resolved_at TIMESTAMPTZ NULL
- resolved_by FK users NULL
- created_at

## 6. Orders, payments and entitlements

### orders
- id UUID PK
- order_number TEXT UNIQUE
- user_id FK users
- certification_id FK certifications
- order_type: COMPLETE_PURCHASE, PREORDER
- payment_status: PENDING, PAID, FAILED, CANCELLED, PARTIALLY_REFUNDED, REFUNDED
- fulfilment_status: NOT_REQUIRED, PREORDERED, PROCESSING, READY, DELIVERED, CANCELLED, REFUNDED
- amount_minor BIGINT CHECK >= 0
- currency CHAR(3)
- payment_provider TEXT
- provider_checkout_id TEXT UNIQUE NULL
- provider_payment_id TEXT UNIQUE NULL
- content_package_id FK content_packages NULL
- promised_delivery_start DATE NULL
- promised_delivery_end DATE NULL
- paid_at, delivered_at, cancelled_at, refunded_at
- created_at, updated_at
- Preorders require a promised delivery window.
- Indexes: (user_id, created_at DESC), (fulfilment_status, promised_delivery_end)

### payment_events
- id UUID PK
- provider, provider_event_id, event_type
- processing_status: RECEIVED, PROCESSED, IGNORED, FAILED
- payload_reference TEXT NULL
- received_at, processed_at
- error_summary TEXT NULL
- UNIQUE (provider, provider_event_id)

### refunds
- id UUID PK
- order_id FK orders
- provider_refund_id TEXT UNIQUE NULL
- amount_minor BIGINT CHECK > 0
- currency CHAR(3)
- status: PENDING, SUCCEEDED, FAILED, CANCELLED
- reason TEXT NULL
- created_by FK users NULL
- created_at, completed_at

### user_entitlements
- id UUID PK
- user_id FK users
- certification_id FK certifications
- entitlement_type: COMPLETE_QUESTION_BANK
- source_order_id FK orders NULL
- content_package_id FK content_packages NULL
- status: PENDING, ACTIVE, REVOKED, EXPIRED
- granted_at, revoked_at, created_at, updated_at
- Use a uniqueness rule to prevent duplicate active grants for the same user/certification/order.
- A preorder entitlement remains PENDING until the bank is published and fulfilment succeeds.

Free access is derived from the configured quota and ordered published questions; it is not a paid entitlement.

## 7. Practice, exams and progress

### practice_sessions
- id UUID PK
- user_id FK users
- certification_id FK certifications
- content_package_id FK content_packages
- scope: FREE, COMPLETE
- status: IN_PROGRESS, SUBMITTED, ABANDONED, EXPIRED
- started_at, submitted_at
- created_at, updated_at

### exam_sessions
- id UUID PK
- user_id FK users
- certification_id FK certifications
- content_package_id FK content_packages
- scope: FREE, COMPLETE
- duration_seconds INTEGER CHECK > 0
- status: IN_PROGRESS, SUBMITTED, EXPIRED, ABANDONED
- started_at, deadline_at, submitted_at
- score_percent NUMERIC(5,2) NULL
- created_at, updated_at

### session_questions
Freezes the exact question set and order for each session.
- id UUID PK
- practice_session_id FK practice_sessions NULL
- exam_session_id FK exam_sessions NULL
- question_id FK dump_questions
- display_order INTEGER
- Exactly one of practice_session_id or exam_session_id must be set.
- Unique order within each session.

### user_answers
- id UUID PK
- session_question_id FK session_questions UNIQUE
- submitted_at TIMESTAMPTZ NULL
- answer_payload JSONB NOT NULL
- is_correct BOOLEAN NULL, calculated server-side
- created_at, updated_at

The API validates answer payloads against question type. Never trust client-calculated scores.

## 8. PDF exports

### pdf_exports
- id UUID PK
- user_id FK users
- certification_id FK certifications
- content_package_id FK content_packages
- scope: FREE, COMPLETE
- include_answers BOOLEAN DEFAULT FALSE
- include_explanations BOOLEAN DEFAULT FALSE
- status: QUEUED, GENERATING, READY, FAILED, EXPIRED
- blob_key TEXT UNIQUE NULL
- expires_at TIMESTAMPTZ NULL
- created_at, completed_at
- CHECK: include_explanations implies include_answers.
- Re-check entitlement at request time and bind the export to an immutable package version.

## 9. Notifications and audit

### notifications
- id UUID PK
- user_id FK users
- type TEXT
- deduplication_key TEXT UNIQUE
- channel: EMAIL, IN_APP
- status: PENDING, SENT, FAILED
- payload JSONB
- sent_at, created_at

### audit_events
- id UUID PK
- actor_user_id FK users NULL
- action TEXT
- entity_type TEXT
- entity_id UUID NULL
- metadata JSONB DEFAULT {}
- created_at TIMESTAMPTZ

Audit uploads, extraction corrections, approvals, publications, entitlement grants/revocations, order transitions, refunds and admin configuration changes.

## 10. Business invariants

1. Free quota cannot be negative and applies to a deterministic subset of published questions in the active package.
2. Changing the active package must not alter an in-progress session; sessions freeze package, question IDs and order.
3. Complete access is activated only after verified payment and, for preorders, successful publication/fulfilment.
4. Refund/cancellation revokes or suspends the related entitlement according to the disclosed policy.
5. Complete PDF export requires an active complete entitlement.
6. PDF exports are bound to a specific content package version.
7. A package cannot be published with unresolved blocking review errors.
8. Questions must have valid question type and required answer structure before publication.
9. Payment status and fulfilment status are independent.
10. Webhook event IDs and provider payment identifiers are unique and idempotent.
11. A preorder's promised delivery window is recorded at purchase and not silently recalculated.
12. Imported content is never written to future AI question tables or altered by AI generation.
13. Scores are computed server-side from stored answer keys.

## 11. Future-phase entities (do not create in MVP)

- ai_questions, ai_answer_options, ai_generation_runs, ai_training_sessions.
- question_comments, comment_votes, comment_moderation_events.

Future AI questions must not share the imported dump_questions table.

## 12. Indexing and transaction notes

- Index foreign keys and common catalogue/status filters.
- Add indexes for published package lookup, question package/order, import batch/status, orders by user/status/deadline, entitlements by user/certification/status, sessions by user/date and exports by user/status/expiry.
- Use partial unique indexes for one current published package per certification and one active complete entitlement where appropriate.
- Use transactions for publication, payment fulfilment and entitlement activation.
- Use row locks or optimistic concurrency for order and package state transitions.
- Keep PDF binaries in Blob Storage, never PostgreSQL.

## 13. Decisions to resolve before physical migrations

- Does a purchase grant lifetime access to the purchased package or later versions?
- Do refunds always revoke access? How are partial refunds handled?
- Is the free subset the first N questions or an admin-curated selection?
- How are figures/images embedded in questions stored and versioned?
- Are explanations single-language or localized?
- Which authentication provider and identity mapping are used?
- Which question formats and parser confidence thresholds are supported?
