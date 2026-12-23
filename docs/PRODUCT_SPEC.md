# Product Specification

**Project:** Certification Hub  
**Version:** 0.3  
**Status:** Updated MVP baseline  
**First certification:** GH-600  
**Business model:** Freemium + one-time purchases + paid preorders

## 1. Product vision

Build a multi-certification SaaS platform for technology certification preparation. The MVP launches with GH-600 but supports adding certifications through administration and bulk content import, without code changes for each certification.

Two distinct content tracks are planned:
- Imported question banks: supplied by the platform owner from sources they are authorized to distribute. Imported questions are preserved and are not generated, rewritten or paraphrased by generative AI.
- AI-generated practice: a separate future feature, clearly labelled and stored independently. It must never be mixed with imported question banks.

## 2. MVP scope

### Multi-certification catalogue
- Create, edit, publish, unpublish and archive certifications.
- Store provider, code, name, description, level, exam objectives and domains.
- Configure an independent free-question quota, complete-content price and availability for each certification.
- Add certifications through administration without application code changes.

### Freemium and complete access
- Free users can access the configured free question quota for each certification.
- A purchase grants access to the certification's current complete question bank for six calendar months from payment. When the bank is updated, purchasers automatically access the latest published bank; older banks are not exposed. After six months, a new purchase is required.
- The backend enforces access rights for questions, practice, exams and downloads.
- Exact quotas and prices are configurable per certification.
- Default free selection is the first N questions across all PDFs imported for that certification; admins can configure a curated free subset per certification.

### Bulk PDF import
Administrators upload a PDF containing many questions; they must not enter questions one by one.

1. Select certification/content package and upload the source PDF.
2. Store the original PDF privately and calculate a checksum.
3. Extract selectable text using deterministic PDF parsing.
4. Use OCR only to transcribe scanned/image-based pages.
5. Detect question boundaries, options, correct answers, supplied explanations and page references.
6. Display a batch preview with confidence indicators and warnings.
7. Allow bulk validation and targeted correction of extraction errors.
8. Require explicit admin approval before publication.

No generative AI is used to create, complete, rewrite or paraphrase imported questions. Preserve the supplied wording and meaning. Ambiguous layouts, missing answers and unreadable figures must be flagged for human review, not guessed. Keep source provenance, parser/OCR version, checksum, page references and audit history. Published packages are versioned; do not silently overwrite them.

### Practice and mock exams
- Practice sessions and timed mock exams use only questions the user is entitled to access.
- Support single-choice and multiple-choice formats.
- Save answers, score attempts and show history and domain-level progress.
- Apply configurable answer-reveal rules; do not reveal answers during an active mock exam unless explicitly in practice mode.

### Customizable PDF downloads
Users can download the free scope or, with a valid complete entitlement, the full question bank. Each export supports:
1. Questions only.
2. Questions + correct answers.
3. Questions + correct answers + supplied explanations.

Do not invent missing answers or explanations. The backend verifies entitlement before generating or serving a file. Include certification, content version and generation date. Store files privately and expire temporary exports according to policy.

### Paid preorders
When free questions are available but the complete bank is not yet published, an administrator can enable a paid preorder:
- Customer pays immediately at checkout.
- The offer clearly states scope, price, 3–5 business-day delivery window and cancellation/refund terms before payment.
- Verified payment creates a paid preorder and pending complete entitlement.
- Admin manages the queue and imports/reviews/publishes the complete bank.
- Publication activates the complete entitlement and triggers customer notification.
- Track PREORDERED, PROCESSING, READY, DELIVERED, CANCELLED and REFUNDED fulfilment states; payment state is tracked separately.
- Track promised delivery windows and flag overdue orders.
- Refunds are limited to paid preorders that cannot be fulfilled. If a preorder cannot be completed, inform the customer and refund the payment; successful refund immediately revokes the related complete entitlement. Ordinary completed purchases are not refundable under the product policy, subject to mandatory consumer law.
- Payment webhooks, entitlement activation and notifications must be idempotent.

### Candidate area
- Profile, certification access, purchase status, practice history, scores and progress.
- PDF download options/history where useful.
- Preorder status and delivery updates.
- Clear distinction between free, complete and preorder content.

### Payments and administration
- Use Stripe Checkout or equivalent hosted checkout; do not store card details.
- Verify signed webhooks server-side and handle duplicate events idempotently.
- Support one-time complete-bank purchases and paid preorders.
- Admin manages certifications, domains, quotas, prices, availability, PDF imports, review batches, content versions, publication, orders, fulfilment and refunds.
- Audit sensitive administrative actions.

## 3. Future phases (not MVP)

### AI-generated training
A separate module and user experience. It may generate original practice questions and explanations based on published learning objectives. It must use separate storage, APIs and sessions; be labelled as AI-generated; retain model/version metadata; and never modify or mix with imported question banks or their PDFs.

### Community discussions
Question-specific comments with upvotes, moderation/reporting and sorting by highest positive vote count. Community comments must be visibly distinct from official answer keys and supplied explanations.

## 4. Product governance and security

- Only ingest and distribute content for which the platform has appropriate rights.
- Keep source PDFs and complete exports private.
- Enforce entitlements server-side; never rely on frontend flags.
- Validate uploads, restrict file types/sizes, scan for malware and log access.
- Maintain provenance and audit trails for imports, corrections, publications, purchases, preorders and refunds.
- Require human approval before content publication.
- Privacy-conscious retention, deletion, backup and security policies.
- Review applicable tax, consumer and refund requirements before launch.

## 5. MVP acceptance criteria

- Admin can add a new certification without code changes and configure its free quota, complete price and availability.
- Admin can upload a multi-question PDF and process it in bulk.
- Selectable-text PDFs and scanned PDFs are supported through parsing/OCR, with uncertain cases flagged.
- Imported questions are not generated or rewritten by generative AI.
- Admin can review and approve batches before publication.
- Free users can access and download only the free scope.
- Complete purchasers can access and download the latest published bank for six months from payment, including any bank updates published during that period.
- Expired access is revoked automatically and requires a new purchase.
- Default free questions are the first N across all PDFs, with an admin override per certification.
- A successfully refunded unfulfillable preorder immediately loses complete access; ordinary purchases are not refundable under the product policy.
- PDF exports support all three answer/explanation options.
- Customers can pay immediately for a preorder when the complete bank is unavailable.
- Admin can fulfil a preorder by publishing the bank; entitlement activates and the customer is notified.
- Preorder status and overdue commitments are visible.
- Multi-certification practice, timed exams, scoring and history work.
- Automated tests cover import, entitlements, PDF options, payments and preorder fulfilment.

## 6. Open decisions

- Exact free quotas and prices per certification.
- Whether subscriptions will be offered after launch.
- PDF parser/OCR provider, supported languages and representative layouts.
- Whether a purchase made before a bank is temporarily unpublished remains usable during a publication transition.
- Detailed preorder cancellation/refund terms and escalation.
- Final stack, authentication provider, email provider and Azure region.
- Launch languages and markets.
