# Database setup

The Prisma schema is the source of truth for the MVP PostgreSQL model.

The initial migration was edited before release. If an earlier version has already been applied to a shared database, do not edit or reset that database: prepare and review a new forward migration with a data backfill instead.

## Generate the initial SQL migration

From the repository root, after installing dependencies and starting the local PostgreSQL service:

> **Warning:** The `DROP DATABASE ... WITH (FORCE)` command below disconnects users and destroys *any* local database named exactly `certification_hub_migration_dev`, including all its data. Use a disposable database and verify the target server and name first.

```bash
npm --prefix backend install
docker compose up -d --wait postgres
docker compose exec -T postgres psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS certification_hub_migration_dev WITH (FORCE)"
docker compose exec -T postgres psql -U postgres -d postgres -c "CREATE DATABASE certification_hub_migration_dev"
export DATABASE_URL="$(grep '^DATABASE_URL=' backend/.env.example | cut -d= -f2- | sed 's@certification_hub?schema=@certification_hub_migration_dev?schema=@')"
npm --prefix backend run prisma:format
npm --prefix backend run prisma:validate
npm --prefix backend run prisma:migrate:dev -- --name init --skip-generate
```

Prisma creates the initial SQL migration under `prisma/migrations/`. Review and commit both `prisma/schema.prisma` and the generated migration.

For a deployment pipeline, use:

```bash
npm --prefix backend run prisma:migrate:deploy
```

Do not use `migrate dev` against staging or production.

## PostgreSQL-specific constraints in the initial migration

Prisma schema cannot express every business invariant. These SQL constraints are appended to the generated migration after the corresponding tables exist:

```sql
-- At most one current published bank per certification.
CREATE UNIQUE INDEX content_packages_one_published_per_certification
ON content_packages (certification_id)
WHERE status = 'PUBLISHED';

-- Defensive numeric constraints.
ALTER TABLE certifications
ADD CONSTRAINT certifications_free_quota_nonnegative
CHECK (free_question_quota >= 0);

ALTER TABLE certifications
ADD CONSTRAINT certifications_complete_price_nonnegative
CHECK (complete_price_minor IS NULL OR complete_price_minor >= 0);

ALTER TABLE certifications
ADD CONSTRAINT certifications_complete_price_requires_currency
CHECK (complete_price_minor IS NULL OR currency IS NOT NULL);

ALTER TABLE source_documents
ADD CONSTRAINT source_documents_size_bytes_positive
CHECK (size_bytes > 0);

ALTER TABLE import_page_results
ADD CONSTRAINT import_page_results_page_number_positive
CHECK (page_number > 0);

ALTER TABLE import_page_results
ADD CONSTRAINT import_page_results_confidence_range
CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1);

ALTER TABLE orders
ADD CONSTRAINT orders_amount_nonnegative
CHECK (amount_minor >= 0);

ALTER TABLE orders
ADD CONSTRAINT orders_preorder_delivery_window
CHECK (
  order_type <> 'PREORDER'
  OR (
    promised_delivery_start IS NOT NULL
    AND promised_delivery_end IS NOT NULL
    AND promised_delivery_start <= promised_delivery_end
  )
);

ALTER TABLE refunds
ADD CONSTRAINT refunds_amount_positive
CHECK (amount_minor > 0);

ALTER TABLE exam_sessions
ADD CONSTRAINT exam_sessions_duration_seconds_positive
CHECK (duration_seconds > 0);

ALTER TABLE session_questions
ADD CONSTRAINT session_questions_exactly_one_parent
CHECK (
  (practice_session_id IS NOT NULL AND exam_session_id IS NULL)
  OR
  (practice_session_id IS NULL AND exam_session_id IS NOT NULL)
);

ALTER TABLE pdf_exports
ADD CONSTRAINT pdf_exports_explanations_require_answers
CHECK (include_explanations = FALSE OR include_answers = TRUE);
```

Composite foreign keys enforce selection/question/package/certification consistency, question/batch/source-document package provenance, batch/import-group package consistency, refund/order currency, and the user and certification of an entitlement's source order. Manual review additions have a unique per-batch idempotency key. The optional package on an order or entitlement must belong to its certification. Deleting a referenced order or package is restricted rather than clearing required identity columns.

The database does not guarantee that a selection's package is currently published, that a question is published, or that a payment or refund workflow is legitimate. See the service contracts below.

## Fresh-database migration verification

The following repeatable check creates a separate empty database, applies all migrations, and asserts the required constraints and partial index are present and validated. It does not modify the default `certification_hub` database.

> **Warning:** The `DROP DATABASE ... WITH (FORCE)` commands below disconnect users and destroy *any* local database named exactly `certification_hub_migration_test`, including all its data. Use a disposable database and verify the target server and name before either the setup or cleanup command.

```bash
docker compose up -d --wait postgres
docker compose exec -T postgres psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS certification_hub_migration_test WITH (FORCE)"
docker compose exec -T postgres psql -U postgres -d postgres -c "CREATE DATABASE certification_hub_migration_test"
export DATABASE_URL="$(grep '^DATABASE_URL=' backend/.env.example | cut -d= -f2- | sed 's@certification_hub?schema=@certification_hub_migration_test?schema=@')"
npm --prefix backend run prisma:migrate:deploy
docker compose exec -T postgres psql -U postgres -d certification_hub_migration_test -v ON_ERROR_STOP=1 < prisma/verify-migration.sql
```

`prisma/verify-migration.sql` is the automated catalog check used by this procedure, including the composite foreign keys and exact partial-index definition. The test database can be removed afterward with `docker compose exec -T postgres psql -U postgres -d postgres -c "DROP DATABASE certification_hub_migration_test WITH (FORCE)"`.

Before approving this foundation, also run `npm --prefix backend run prisma:validate` and `npm --prefix backend run prisma:generate`. On a disposable database, exercise rejected cross-certification selections, mismatched question/batch packages, mismatched order/entitlement identities and refund currencies, as well as valid inserts and nullable source orders. Check that malformed or invalid partial indexes fail the catalog verification. When the services exist, test concurrent refund reservations, provider timeouts/replays and publication/selection races.

## Important application invariants

- **Content publication and curated selections:** In the future content-publication and free-selection services, lock the certification row (`SELECT ... FOR UPDATE`) in every transaction that changes the published package, question publication status, or curated selections. Under that same lock, validate that every selected question is published and belongs to the current `PUBLISHED` package, and atomically replace or clear stale selections when publishing, unpublishing, or superseding content. Set the old package to `SUPERSEDED` before setting its replacement to `PUBLISHED` within the same transaction, because the unique index is immediate. Candidate reads must filter by the currently published package and published questions, in one consistent query/snapshot. A partial index ensures at most one published package, not that one exists; cross-table status changes cannot be enforced by an ordinary foreign key or CHECK.
- **Payment confirmation:** In the future payment/webhook service, authenticate the provider event and verify the actual paid amount, currency, payment identity and order. Deduplicate using provider event and payment IDs, lock the order, then atomically record the event, payment transition and entitlement creation/activation in one database transaction. Activate preorders only after fulfilment; use the verified payment timestamp for expiry. Retries, duplicate and out-of-order events must not reactivate refunded access.
- **Refund eligibility and ceiling:** In the future refund service, serialize *all* refund creation, status changes, payment and fulfilment transitions on the same locked order row. Before reserving a refund, verify a confirmed paid, unfulfilled and unfulfillable preorder, subject to mandatory law; record any legally required exceptions under an explicitly approved policy. Under that lock, require the sum of `PENDING` and `SUCCEEDED` refunds plus the new reservation to be no greater than the verified amount paid. Failed or cancelled reservations may be released only after the provider's final outcome is known. A row CHECK cannot safely enforce this cross-row sum or the mutable order state.
- **Provider coordination:** Commit the pending refund reservation before calling the external provider with a stable idempotency key. Retain the reservation across timeouts and reconcile ambiguous results with the provider before retrying or releasing it. On confirmed success, lock the order and atomically record the successful refund, update payment/fulfilment state, revoke the associated entitlement and record the event; replay must be idempotent. Database transactions cannot include the external provider, so reconcile provider-initiated refunds and failed/interrupted webhooks as well. Prevent fulfilment and refund transitions from racing under the same lock.
- **Source-less entitlements:** `source_order_id` is nullable; the future entitlement service must explicitly authorize and audit any non-purchase grant and never treat a missing source as payment confirmation.
- A complete entitlement is valid only when `status = ACTIVE`, `expires_at > now()`, and no successful preorder refund has revoked it.
- `expires_at` is calculated from the verified payment timestamp plus six calendar months. Do not approximate six months as 180 days.
- On bank publication, candidate queries resolve to the single current `PUBLISHED` package. Historical packages are not candidate-selectable.
- For `DEFAULT_FIRST_N`, select the first N published questions across the certification's PDFs, ordered deterministically by package display order and question display order. For `CURATED`, use `free_question_selections`.
- A refunded unfulfillable preorder immediately changes its entitlement to `REVOKED`.
- Keep started sessions pinned to their selected package and question IDs until they end.

## Local development environment

Set `DATABASE_URL` to a PostgreSQL connection string. User email addresses are stored in a unique VARCHAR column. The API must normalize email addresses to lowercase before insert/update and lookup to ensure consistent identity matching.
