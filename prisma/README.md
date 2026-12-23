# Database setup

The Prisma schema is the source of truth for the MVP PostgreSQL model.

## Generate the initial SQL migration

From the repository root, after installing dependencies and starting the local PostgreSQL service:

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
-- One and only one current published bank per certification.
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

The application must additionally validate that each curated free question belongs to the certification's current published package. The database cannot express that cross-table invariant with a simple CHECK constraint.

## Fresh-database migration verification

The following repeatable check creates a separate empty database, applies all migrations, and asserts the required constraints and partial index are present and validated. It does not modify the default `certification_hub` database.

```bash
docker compose up -d --wait postgres
docker compose exec -T postgres psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS certification_hub_migration_test WITH (FORCE)"
docker compose exec -T postgres psql -U postgres -d postgres -c "CREATE DATABASE certification_hub_migration_test"
export DATABASE_URL="$(grep '^DATABASE_URL=' backend/.env.example | cut -d= -f2- | sed 's@certification_hub?schema=@certification_hub_migration_test?schema=@')"
npm --prefix backend run prisma:migrate:deploy
docker compose exec -T postgres psql -U postgres -d certification_hub_migration_test -v ON_ERROR_STOP=1 < prisma/verify-migration.sql
```

`prisma/verify-migration.sql` is the automated catalog check used by this procedure. The test database can be removed afterward with `docker compose exec -T postgres psql -U postgres -d postgres -c "DROP DATABASE certification_hub_migration_test WITH (FORCE)"`.

## Important application invariants

- A complete entitlement is valid only when `status = ACTIVE`, `expires_at > now()`, and no successful preorder refund has revoked it.
- `expires_at` is calculated from the verified payment timestamp plus six calendar months. Do not approximate six months as 180 days.
- On bank publication, candidate queries resolve to the single current `PUBLISHED` package. Historical packages are not candidate-selectable.
- For `DEFAULT_FIRST_N`, select the first N published questions across the certification's PDFs, ordered deterministically by package display order and question display order. For `CURATED`, use `free_question_selections`.
- A refunded unfulfillable preorder immediately changes its entitlement to `REVOKED`.
- Keep started sessions pinned to their selected package and question IDs until they end.

## Local development environment

Set `DATABASE_URL` to a PostgreSQL connection string. User email addresses are stored in a unique VARCHAR column. The API must normalize email addresses to lowercase before insert/update and lookup to ensure consistent identity matching.
