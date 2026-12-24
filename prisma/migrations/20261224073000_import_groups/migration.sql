CREATE TABLE "import_groups" (
    "id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_groups_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "import_batches"
ADD COLUMN "import_group_id" UUID,
ADD COLUMN "retry_count" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "import_page_results"
ADD COLUMN "extracted_text" TEXT;

ALTER TABLE "dump_questions"
ADD COLUMN "review_idempotency_key" UUID;

CREATE INDEX "import_groups_content_package_id_created_at_idx"
ON "import_groups"("content_package_id", "created_at");

CREATE INDEX "import_groups_created_by_idx"
ON "import_groups"("created_by");

CREATE INDEX "import_batches_import_group_id_idx"
ON "import_batches"("import_group_id");

CREATE UNIQUE INDEX "dump_questions_import_batch_id_review_idempotency_key_key"
ON "dump_questions"("import_batch_id", "review_idempotency_key");

ALTER TABLE "import_groups"
ADD CONSTRAINT "import_groups_content_package_id_fkey"
FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "import_groups"
ADD CONSTRAINT "import_groups_created_by_fkey"
FOREIGN KEY ("created_by") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "import_groups_id_content_package_id_key"
ON "import_groups"("id", "content_package_id");

ALTER TABLE "import_batches"
ADD CONSTRAINT "import_batches_import_group_id_content_package_id_fkey"
FOREIGN KEY ("import_group_id", "content_package_id")
REFERENCES "import_groups"("id", "content_package_id")
ON DELETE CASCADE ON UPDATE CASCADE;
