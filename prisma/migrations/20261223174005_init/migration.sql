-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION', 'DELETED');

-- CreateEnum
CREATE TYPE "RoleCode" AS ENUM ('USER', 'CONTENT_EDITOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "CertificationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AvailabilityMode" AS ENUM ('FREE_ONLY', 'COMPLETE_FOR_SALE', 'PREORDER', 'COMPLETE_AVAILABLE');

-- CreateEnum
CREATE TYPE "FreeSelectionMode" AS ENUM ('DEFAULT_FIRST_N', 'CURATED');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('DRAFT', 'IMPORTING', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MalwareScanStatus" AS ENUM ('PENDING', 'CLEAN', 'REJECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('QUEUED', 'PROCESSING', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExtractionMethod" AS ENUM ('PDF_TEXT', 'OCR', 'MIXED', 'FAILED');

-- CreateEnum
CREATE TYPE "PageResultStatus" AS ENUM ('OK', 'WARNING', 'FAILED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'ORDERING', 'OTHER');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('DRAFT', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OrderType" AS ENUM ('COMPLETE_PURCHASE', 'PREORDER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentEventProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "FulfilmentStatus" AS ENUM ('NOT_REQUIRED', 'PREORDERED', 'PROCESSING', 'READY', 'DELIVERED', 'CANCELLED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EntitlementType" AS ENUM ('COMPLETE_QUESTION_BANK');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SessionScope" AS ENUM ('FREE', 'COMPLETE');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'ABANDONED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ExamSessionStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'GENERATING', 'READY', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "WarningSeverity" AS ENUM ('INFO', 'WARNING', 'ERROR');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "password_hash" TEXT,
    "display_name" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "email_verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" "RoleCode" NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "certification_providers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "certification_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certifications" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "level" TEXT,
    "status" "CertificationStatus" NOT NULL DEFAULT 'DRAFT',
    "free_question_quota" INTEGER NOT NULL DEFAULT 0,
    "free_selection_mode" "FreeSelectionMode" NOT NULL DEFAULT 'DEFAULT_FIRST_N',
    "complete_price_minor" BIGINT,
    "currency" CHAR(3),
    "availability_mode" "AvailabilityMode" NOT NULL DEFAULT 'FREE_ONLY',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "certifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certification_domains" (
    "id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "objective_reference" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "certification_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_packages" (
    "id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "version_label" TEXT NOT NULL,
    "status" "PackageStatus" NOT NULL DEFAULT 'DRAFT',
    "source_summary" TEXT,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),

    CONSTRAINT "content_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_documents" (
    "id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "original_filename" TEXT NOT NULL,
    "blob_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "malware_scan_status" "MalwareScanStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "source_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL,
    "source_document_id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'QUEUED',
    "parser_name" TEXT,
    "parser_version" TEXT,
    "ocr_provider" TEXT,
    "ocr_version" TEXT,
    "pages_total" INTEGER,
    "questions_detected" INTEGER NOT NULL DEFAULT 0,
    "questions_accepted" INTEGER NOT NULL DEFAULT 0,
    "warnings_count" INTEGER NOT NULL DEFAULT 0,
    "error_summary" TEXT,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "validated_at" TIMESTAMPTZ(6),
    "validated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_page_results" (
    "id" UUID NOT NULL,
    "import_batch_id" UUID NOT NULL,
    "page_number" INTEGER NOT NULL,
    "extraction_method" "ExtractionMethod" NOT NULL,
    "confidence" DECIMAL(5,4),
    "status" "PageResultStatus" NOT NULL DEFAULT 'OK',
    "warning_codes" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "import_page_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dump_questions" (
    "id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "domain_id" UUID,
    "import_batch_id" UUID NOT NULL,
    "source_page_start" INTEGER,
    "source_page_end" INTEGER,
    "source_question_reference" TEXT,
    "question_type" "QuestionType" NOT NULL,
    "question_text" TEXT NOT NULL,
    "display_order" INTEGER NOT NULL,
    "review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dump_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dump_answer_options" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "option_key" TEXT,
    "option_text" TEXT NOT NULL,
    "is_correct" BOOLEAN,
    "display_order" INTEGER NOT NULL,

    CONSTRAINT "dump_answer_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dump_explanations" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "explanation_text" TEXT NOT NULL,
    "source_page_start" INTEGER,
    "source_page_end" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dump_explanations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "free_question_selections" (
    "id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "display_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "free_question_selections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_warnings" (
    "id" UUID NOT NULL,
    "import_batch_id" UUID NOT NULL,
    "question_id" UUID,
    "page_number" INTEGER,
    "severity" "WarningSeverity" NOT NULL,
    "code" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_warnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "order_type" "OrderType" NOT NULL,
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "fulfilment_status" "FulfilmentStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "payment_provider" TEXT,
    "provider_checkout_id" TEXT,
    "provider_payment_id" TEXT,
    "content_package_id" UUID,
    "access_expires_at" TIMESTAMPTZ(6),
    "promised_delivery_start" DATE,
    "promised_delivery_end" DATE,
    "paid_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "refunded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "processing_status" "PaymentEventProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "payload_reference" TEXT,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "error_summary" TEXT,
    "order_id" UUID,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider_refund_id" TEXT,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "entitlement_type" "EntitlementType" NOT NULL DEFAULT 'COMPLETE_QUESTION_BANK',
    "source_order_id" UUID,
    "content_package_id" UUID,
    "status" "EntitlementStatus" NOT NULL DEFAULT 'PENDING',
    "granted_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "scope" "SessionScope" NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "practice_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "scope" "SessionScope" NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "status" "ExamSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMPTZ(6) NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "score_percent" DECIMAL(5,2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "exam_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_questions" (
    "id" UUID NOT NULL,
    "practice_session_id" UUID,
    "exam_session_id" UUID,
    "question_id" UUID NOT NULL,
    "display_order" INTEGER NOT NULL,

    CONSTRAINT "session_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_answers" (
    "id" UUID NOT NULL,
    "session_question_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "answer_payload" JSONB NOT NULL,
    "is_correct" BOOLEAN,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pdf_exports" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "certification_id" UUID NOT NULL,
    "content_package_id" UUID NOT NULL,
    "scope" "SessionScope" NOT NULL,
    "include_answers" BOOLEAN NOT NULL DEFAULT false,
    "include_explanations" BOOLEAN NOT NULL DEFAULT false,
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "blob_key" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "pdf_exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "deduplication_key" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "certification_providers_code_key" ON "certification_providers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "certifications_slug_key" ON "certifications"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "certifications_provider_id_code_key" ON "certifications"("provider_id", "code");

-- CreateIndex
CREATE INDEX "certification_domains_certification_id_display_order_idx" ON "certification_domains"("certification_id", "display_order");

-- CreateIndex
CREATE INDEX "content_packages_certification_id_status_idx" ON "content_packages"("certification_id", "status");

-- CreateIndex
CREATE INDEX "content_packages_created_by_idx" ON "content_packages"("created_by");

-- CreateIndex
CREATE INDEX "content_packages_approved_by_idx" ON "content_packages"("approved_by");

-- CreateIndex
CREATE INDEX "content_packages_published_by_idx" ON "content_packages"("published_by");

-- CreateIndex
CREATE UNIQUE INDEX "content_packages_certification_id_version_label_key" ON "content_packages"("certification_id", "version_label");

CREATE UNIQUE INDEX "content_packages_id_certification_id_key" ON "content_packages"("id", "certification_id");

-- CreateIndex
CREATE UNIQUE INDEX "source_documents_blob_key_key" ON "source_documents"("blob_key");

-- CreateIndex
CREATE INDEX "source_documents_uploaded_by_idx" ON "source_documents"("uploaded_by");

-- CreateIndex
CREATE UNIQUE INDEX "source_documents_content_package_id_sha256_key" ON "source_documents"("content_package_id", "sha256");

CREATE UNIQUE INDEX "source_documents_id_content_package_id_key" ON "source_documents"("id", "content_package_id");

CREATE UNIQUE INDEX "import_batches_id_content_package_id_key" ON "import_batches"("id", "content_package_id");

-- CreateIndex
CREATE INDEX "import_batches_source_document_id_idx" ON "import_batches"("source_document_id");

-- CreateIndex
CREATE INDEX "import_batches_validated_by_idx" ON "import_batches"("validated_by");

-- CreateIndex
CREATE UNIQUE INDEX "import_page_results_import_batch_id_page_number_key" ON "import_page_results"("import_batch_id", "page_number");

-- CreateIndex
CREATE INDEX "dump_questions_content_package_id_is_published_display_orde_idx" ON "dump_questions"("content_package_id", "is_published", "display_order");

-- CreateIndex
CREATE INDEX "dump_questions_import_batch_id_review_status_idx" ON "dump_questions"("import_batch_id", "review_status");

-- CreateIndex
CREATE INDEX "dump_questions_domain_id_idx" ON "dump_questions"("domain_id");

-- CreateIndex
CREATE UNIQUE INDEX "dump_questions_content_package_id_display_order_key" ON "dump_questions"("content_package_id", "display_order");

CREATE UNIQUE INDEX "dump_questions_id_content_package_id_key" ON "dump_questions"("id", "content_package_id");

-- CreateIndex
CREATE UNIQUE INDEX "dump_answer_options_question_id_display_order_key" ON "dump_answer_options"("question_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "dump_explanations_question_id_key" ON "dump_explanations"("question_id");

-- CreateIndex
CREATE INDEX "free_question_selections_question_id_idx" ON "free_question_selections"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "free_question_selections_certification_id_question_id_key" ON "free_question_selections"("certification_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "free_question_selections_certification_id_display_order_key" ON "free_question_selections"("certification_id", "display_order");

CREATE INDEX "free_selections_package_certification_idx" ON "free_question_selections"("content_package_id", "certification_id");

-- CreateIndex
CREATE INDEX "import_warnings_import_batch_id_idx" ON "import_warnings"("import_batch_id");

-- CreateIndex
CREATE INDEX "import_warnings_question_id_idx" ON "import_warnings"("question_id");

-- CreateIndex
CREATE INDEX "import_warnings_resolved_by_idx" ON "import_warnings"("resolved_by");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

CREATE UNIQUE INDEX "orders_id_user_id_certification_id_key" ON "orders"("id", "user_id", "certification_id");

CREATE UNIQUE INDEX "orders_id_currency_key" ON "orders"("id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "orders_provider_checkout_id_key" ON "orders"("provider_checkout_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_provider_payment_id_key" ON "orders"("provider_payment_id");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_fulfilment_status_promised_delivery_end_idx" ON "orders"("fulfilment_status", "promised_delivery_end");

-- CreateIndex
CREATE INDEX "orders_user_id_payment_status_created_at_idx" ON "orders"("user_id", "payment_status", "created_at");

-- CreateIndex
CREATE INDEX "orders_user_id_fulfilment_status_promised_delivery_end_idx" ON "orders"("user_id", "fulfilment_status", "promised_delivery_end");

-- CreateIndex
CREATE INDEX "orders_certification_id_idx" ON "orders"("certification_id");

-- CreateIndex
CREATE INDEX "orders_content_package_id_idx" ON "orders"("content_package_id");

-- CreateIndex
CREATE INDEX "payment_events_order_id_idx" ON "payment_events"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_provider_provider_event_id_key" ON "payment_events"("provider", "provider_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_refund_id_key" ON "refunds"("provider_refund_id");

-- CreateIndex
CREATE INDEX "refunds_order_id_idx" ON "refunds"("order_id");

-- CreateIndex
CREATE INDEX "refunds_created_by_idx" ON "refunds"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "user_entitlements_source_order_id_key" ON "user_entitlements"("source_order_id");

CREATE UNIQUE INDEX "entitlements_order_user_certification_key" ON "user_entitlements"("source_order_id", "user_id", "certification_id");

-- CreateIndex
CREATE INDEX "user_entitlements_user_id_certification_id_status_expires_a_idx" ON "user_entitlements"("user_id", "certification_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "user_entitlements_content_package_id_idx" ON "user_entitlements"("content_package_id");

-- CreateIndex
CREATE INDEX "practice_sessions_user_id_created_at_idx" ON "practice_sessions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "practice_sessions_certification_id_idx" ON "practice_sessions"("certification_id");

-- CreateIndex
CREATE INDEX "practice_sessions_content_package_id_idx" ON "practice_sessions"("content_package_id");

-- CreateIndex
CREATE INDEX "exam_sessions_user_id_created_at_idx" ON "exam_sessions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "exam_sessions_certification_id_idx" ON "exam_sessions"("certification_id");

-- CreateIndex
CREATE INDEX "exam_sessions_content_package_id_idx" ON "exam_sessions"("content_package_id");

-- CreateIndex
CREATE INDEX "session_questions_question_id_idx" ON "session_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_questions_practice_session_id_display_order_key" ON "session_questions"("practice_session_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "session_questions_exam_session_id_display_order_key" ON "session_questions"("exam_session_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "user_answers_session_question_id_key" ON "user_answers"("session_question_id");

-- CreateIndex
CREATE UNIQUE INDEX "pdf_exports_blob_key_key" ON "pdf_exports"("blob_key");

-- CreateIndex
CREATE INDEX "pdf_exports_user_id_status_expires_at_idx" ON "pdf_exports"("user_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "pdf_exports_certification_id_idx" ON "pdf_exports"("certification_id");

-- CreateIndex
CREATE INDEX "pdf_exports_content_package_id_idx" ON "pdf_exports"("content_package_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_deduplication_key_key" ON "notifications"("deduplication_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_idx" ON "notifications"("user_id");

-- CreateIndex
CREATE INDEX "audit_events_entity_type_entity_id_created_at_idx" ON "audit_events"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_user_id_idx" ON "audit_events"("actor_user_id");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certifications" ADD CONSTRAINT "certifications_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "certification_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certification_domains" ADD CONSTRAINT "certification_domains_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_packages" ADD CONSTRAINT "content_packages_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_documents" ADD CONSTRAINT "source_documents_content_package_id_fkey" FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_documents" ADD CONSTRAINT "source_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_document_package_fkey" FOREIGN KEY ("source_document_id", "content_package_id") REFERENCES "source_documents"("id", "content_package_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_validated_by_fkey" FOREIGN KEY ("validated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_page_results" ADD CONSTRAINT "import_page_results_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dump_questions" ADD CONSTRAINT "dump_questions_content_package_id_fkey" FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dump_questions" ADD CONSTRAINT "dump_questions_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "certification_domains"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dump_questions" ADD CONSTRAINT "dump_questions_batch_package_fkey" FOREIGN KEY ("import_batch_id", "content_package_id") REFERENCES "import_batches"("id", "content_package_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dump_answer_options" ADD CONSTRAINT "dump_answer_options_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "dump_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dump_explanations" ADD CONSTRAINT "dump_explanations_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "dump_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "free_question_selections" ADD CONSTRAINT "free_question_selections_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "free_question_selections" ADD CONSTRAINT "free_selections_package_certification_fkey" FOREIGN KEY ("content_package_id", "certification_id") REFERENCES "content_packages"("id", "certification_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "free_question_selections" ADD CONSTRAINT "free_selections_question_package_fkey" FOREIGN KEY ("question_id", "content_package_id") REFERENCES "dump_questions"("id", "content_package_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_warnings" ADD CONSTRAINT "import_warnings_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_warnings" ADD CONSTRAINT "import_warnings_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "dump_questions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_warnings" ADD CONSTRAINT "import_warnings_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_package_certification_fkey" FOREIGN KEY ("content_package_id", "certification_id") REFERENCES "content_packages"("id", "certification_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_currency_fkey" FOREIGN KEY ("order_id", "currency") REFERENCES "orders"("id", "currency") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_entitlements" ADD CONSTRAINT "user_entitlements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_entitlements" ADD CONSTRAINT "user_entitlements_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_entitlements" ADD CONSTRAINT "entitlements_order_user_certification_fkey" FOREIGN KEY ("source_order_id", "user_id", "certification_id") REFERENCES "orders"("id", "user_id", "certification_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_entitlements" ADD CONSTRAINT "entitlements_package_certification_fkey" FOREIGN KEY ("content_package_id", "certification_id") REFERENCES "content_packages"("id", "certification_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_sessions" ADD CONSTRAINT "practice_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_sessions" ADD CONSTRAINT "practice_sessions_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_sessions" ADD CONSTRAINT "practice_sessions_content_package_id_fkey" FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_content_package_id_fkey" FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_questions" ADD CONSTRAINT "session_questions_practice_session_id_fkey" FOREIGN KEY ("practice_session_id") REFERENCES "practice_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_questions" ADD CONSTRAINT "session_questions_exam_session_id_fkey" FOREIGN KEY ("exam_session_id") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_questions" ADD CONSTRAINT "session_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "dump_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_answers" ADD CONSTRAINT "user_answers_session_question_id_fkey" FOREIGN KEY ("session_question_id") REFERENCES "session_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdf_exports" ADD CONSTRAINT "pdf_exports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdf_exports" ADD CONSTRAINT "pdf_exports_certification_id_fkey" FOREIGN KEY ("certification_id") REFERENCES "certifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdf_exports" ADD CONSTRAINT "pdf_exports_content_package_id_fkey" FOREIGN KEY ("content_package_id") REFERENCES "content_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One and only one current published bank per certification.
CREATE UNIQUE INDEX "content_packages_one_published_per_certification"
ON "content_packages" ("certification_id")
WHERE "status" = 'PUBLISHED';

-- Defensive numeric constraints.
ALTER TABLE "certifications"
ADD CONSTRAINT "certifications_free_quota_nonnegative"
CHECK ("free_question_quota" >= 0);

ALTER TABLE "certifications"
ADD CONSTRAINT "certifications_complete_price_nonnegative"
CHECK ("complete_price_minor" IS NULL OR "complete_price_minor" >= 0);

ALTER TABLE "certifications"
ADD CONSTRAINT "certifications_complete_price_requires_currency"
CHECK ("complete_price_minor" IS NULL OR "currency" IS NOT NULL);

ALTER TABLE "source_documents"
ADD CONSTRAINT "source_documents_size_bytes_positive"
CHECK ("size_bytes" > 0);

ALTER TABLE "import_page_results"
ADD CONSTRAINT "import_page_results_page_number_positive"
CHECK ("page_number" > 0);

ALTER TABLE "import_page_results"
ADD CONSTRAINT "import_page_results_confidence_range"
CHECK ("confidence" IS NULL OR "confidence" BETWEEN 0 AND 1);

ALTER TABLE "orders"
ADD CONSTRAINT "orders_amount_nonnegative"
CHECK ("amount_minor" >= 0);

ALTER TABLE "orders"
ADD CONSTRAINT "orders_preorder_delivery_window"
CHECK (
  "order_type" <> 'PREORDER'
  OR (
    "promised_delivery_start" IS NOT NULL
    AND "promised_delivery_end" IS NOT NULL
    AND "promised_delivery_start" <= "promised_delivery_end"
  )
);

ALTER TABLE "refunds"
ADD CONSTRAINT "refunds_amount_positive"
CHECK ("amount_minor" > 0);

ALTER TABLE "exam_sessions"
ADD CONSTRAINT "exam_sessions_duration_seconds_positive"
CHECK ("duration_seconds" > 0);

ALTER TABLE "session_questions"
ADD CONSTRAINT "session_questions_exactly_one_parent"
CHECK (
  ("practice_session_id" IS NOT NULL AND "exam_session_id" IS NULL)
  OR
  ("practice_session_id" IS NULL AND "exam_session_id" IS NOT NULL)
);

ALTER TABLE "pdf_exports"
ADD CONSTRAINT "pdf_exports_explanations_require_answers"
CHECK ("include_explanations" = FALSE OR "include_answers" = TRUE);
