DO $$
DECLARE
  missing_constraints TEXT;
BEGIN
  SELECT string_agg(expected.table_name || '.' || expected.constraint_name, ', ')
  INTO missing_constraints
  FROM (VALUES
    ('certifications', 'certifications_free_quota_nonnegative'),
    ('certifications', 'certifications_complete_price_nonnegative'),
    ('certifications', 'certifications_complete_price_requires_currency'),
    ('source_documents', 'source_documents_size_bytes_positive'),
    ('import_page_results', 'import_page_results_page_number_positive'),
    ('import_page_results', 'import_page_results_confidence_range'),
    ('orders', 'orders_amount_nonnegative'),
    ('orders', 'orders_preorder_delivery_window'),
    ('refunds', 'refunds_amount_positive'),
    ('exam_sessions', 'exam_sessions_duration_seconds_positive'),
    ('session_questions', 'session_questions_exactly_one_parent'),
    ('pdf_exports', 'pdf_exports_explanations_require_answers')
  ) AS expected(table_name, constraint_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = to_regclass(format('public.%I', expected.table_name))
      AND conname = expected.constraint_name
      AND contype = 'c'
      AND convalidated
  );

  IF missing_constraints IS NOT NULL THEN
    RAISE EXCEPTION 'Missing or unvalidated check constraints: %', missing_constraints;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index
    JOIN pg_class ON pg_class.oid = pg_index.indexrelid
    JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
    JOIN pg_attribute AS indexed_column
      ON indexed_column.attrelid = pg_index.indrelid
     AND indexed_column.attname = 'certification_id'
     AND NOT indexed_column.attisdropped
    JOIN pg_attribute AS status_column
      ON status_column.attrelid = pg_index.indrelid
     AND status_column.attname = 'status'
     AND NOT status_column.attisdropped
    WHERE pg_namespace.nspname = 'public'
      AND pg_class.relname = 'content_packages_one_published_per_certification'
      AND pg_index.indrelid = to_regclass('public.content_packages')
      AND pg_index.indisunique
      AND pg_index.indisvalid
      AND pg_index.indisready
      AND pg_index.indnkeyatts = 1
      AND pg_index.indnatts = 1
      AND pg_index.indkey[0] = indexed_column.attnum
      AND pg_index.indexprs IS NULL
      AND pg_get_expr(pg_index.indpred, pg_index.indrelid) =
          format('(%I = %L::%s)', 'status', 'PUBLISHED', format_type(status_column.atttypid, NULL))
  ) THEN
    RAISE EXCEPTION 'Missing or invalid partial unique index for published content packages';
  END IF;

  RAISE NOTICE 'Migration constraints verified';
END
$$;
