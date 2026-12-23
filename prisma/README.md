# Database setup

The Prisma schema is the source of truth for the MVP PostgreSQL model.

## Generate the initial SQL migration

From the repository root, after installing dependencies and configuring a disposable local PostgreSQL database:

```bash
npx prisma format
npx prisma validate
npx prisma migrate dev --name init
npx prisma generate
```

Prisma will create the initial SQL migration under `prisma/migrations/`. Review and commit both `prisma/schema.prisma` and the generated migration.

For a deployment pipeline, use:

```bash
npx prisma migrate deploy
```

Do not use `migrate dev` against staging or production.

## PostgreSQL-specific constraints to add to the generated initial migration

Prisma schema cannot express every business invariant. Add these SQL statements to the generated migration after the corresponding tables exist:

```sql
-- One and only one current published bank per certification.
CREATE UNIQUE INDEX content_packages_one_published_per_certification
ON content_packages (certification_id)
WHERE status = 'PUBLISHED';

-- A question can only be selected as free for the certification it belongs to.
ALTER TABLE free_question_selections
ADD CONSTRAINT free_selection_question_certification_fk
FOREIGN KEY (certification_id)
REFERENCES certifications (id);

-- Defensive numeric constraints.
ALTER TABLE certifications
ADD CONSTRAINT certifications_free_quota_nonnegative
CHECK (free_question_quota >= 0);

ALTER TABLE certifications
ADD CONSTRAINT certifications_complete_price_nonnegative
CHECK (complete_price_minor IS NULL OR complete_price_minor >= 0);

ALTER TABLE orders
ADD CONSTRAINT orders_amount_nonnegative
CHECK (amount_minor >= 0);

ALTER TABLE refunds
ADD CONSTRAINT refunds_amount_positive
CHECK (amount_minor > 0);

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

## Important application invariants

- A complete entitlement is valid only when `status = ACTIVE`, `expires_at > now()`, and no successful preorder refund has revoked it.
- `expires_at` is calculated from the verified payment timestamp plus six calendar months. Do not approximate six months as 180 days.
- On bank publication, candidate queries resolve to the single current `PUBLISHED` package. Historical packages are not candidate-selectable.
- For `DEFAULT_FIRST_N`, select the first N published questions across the certification's PDFs, ordered deterministically by package display order and question display order. For `CURATED`, use `free_question_selections`.
- A refunded unfulfillable preorder immediately changes its entitlement to `REVOKED`.
- Keep started sessions pinned to their selected package and question IDs until they end.

## Local development environment

Set `DATABASE_URL` to a PostgreSQL connection string. The database role must be allowed to create the `citext` extension because user email addresses use PostgreSQL CITEXT.
