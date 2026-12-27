DO $$
DECLARE
  missing_constraints TEXT;
  missing_foreign_keys TEXT;
  missing_import_columns TEXT;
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

  SELECT string_agg(expected.constraint_name, ', ')
  INTO missing_foreign_keys
  FROM (VALUES
    ('import_batches', 'import_batches_document_package_fkey', ARRAY['source_document_id', 'content_package_id'], 'source_documents', ARRAY['id', 'content_package_id']),
    ('import_batches', 'import_batches_import_group_id_content_package_id_fkey', ARRAY['import_group_id', 'content_package_id'], 'import_groups', ARRAY['id', 'content_package_id']),
    ('dump_questions', 'dump_questions_batch_package_fkey', ARRAY['import_batch_id', 'content_package_id'], 'import_batches', ARRAY['id', 'content_package_id']),
    ('free_question_selections', 'free_selections_package_certification_fkey', ARRAY['content_package_id', 'certification_id'], 'content_packages', ARRAY['id', 'certification_id']),
    ('free_question_selections', 'free_selections_question_package_fkey', ARRAY['question_id', 'content_package_id'], 'dump_questions', ARRAY['id', 'content_package_id']),
    ('orders', 'orders_package_certification_fkey', ARRAY['content_package_id', 'certification_id'], 'content_packages', ARRAY['id', 'certification_id']),
    ('refunds', 'refunds_order_currency_fkey', ARRAY['order_id', 'currency'], 'orders', ARRAY['id', 'currency']),
    ('user_entitlements', 'entitlements_order_user_certification_fkey', ARRAY['source_order_id', 'user_id', 'certification_id'], 'orders', ARRAY['id', 'user_id', 'certification_id']),
    ('user_entitlements', 'entitlements_package_certification_fkey', ARRAY['content_package_id', 'certification_id'], 'content_packages', ARRAY['id', 'certification_id'])
  ) AS expected(table_name, constraint_name, source_columns, referenced_table, referenced_columns)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS c
    WHERE c.conrelid = to_regclass(format('public.%I', expected.table_name))
      AND c.confrelid = to_regclass(format('public.%I', expected.referenced_table))
      AND c.conname = expected.constraint_name
      AND c.contype = 'f'
      AND c.convalidated
      AND c.confdeltype = CASE WHEN expected.table_name IN ('import_batches', 'free_question_selections') THEN 'c'::"char" ELSE 'r'::"char" END
      AND ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, n)
                JOIN pg_attribute AS a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.n) = expected.source_columns
      AND ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, n)
                JOIN pg_attribute AS a ON a.attrelid = c.confrelid AND a.attnum = k.attnum ORDER BY k.n) = expected.referenced_columns
  );

  IF missing_foreign_keys IS NOT NULL THEN
    RAISE EXCEPTION 'Missing, incorrect or unvalidated composite foreign keys: %', missing_foreign_keys;
  END IF;

  SELECT string_agg(expected.table_name || '.' || expected.column_name, ', ')
  INTO missing_import_columns
  FROM (VALUES
    ('import_batches', 'import_group_id'),
    ('import_batches', 'retry_count'),
    ('import_page_results', 'extracted_text'),
    ('dump_questions', 'review_idempotency_key')
  ) AS expected(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = to_regclass(format('public.%I', expected.table_name))
      AND attname = expected.column_name
      AND NOT attisdropped
  );

  IF missing_import_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Missing import workflow columns: %', missing_import_columns;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.dump_questions')
      AND attname = 'import_batch_id'
      AND NOT attisdropped
      AND NOT attnotnull
  ) THEN
    RAISE EXCEPTION 'dump_questions.import_batch_id must remain nullable for manual questions';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS i
    JOIN pg_class AS index_name ON index_name.oid = i.indexrelid
    WHERE index_name.relname = 'dump_questions_import_batch_id_review_idempotency_key_key'
      AND i.indrelid = to_regclass('public.dump_questions')
      AND i.indisunique AND i.indisvalid AND i.indisready
      AND i.indnkeyatts = 2 AND i.indnatts = 2
      AND i.indpred IS NULL AND i.indexprs IS NULL
  ) THEN
    RAISE EXCEPTION 'Missing or invalid manual question idempotency index';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS i
    JOIN pg_attribute AS a ON a.attrelid = i.indrelid AND a.attname = 'source_order_id' AND NOT a.attisdropped
    WHERE i.indrelid = to_regclass('public.user_entitlements')
      AND i.indisunique AND i.indisvalid AND i.indisready
      AND i.indnkeyatts = 1 AND i.indnatts = 1 AND i.indkey[0] = a.attnum
      AND i.indpred IS NULL AND i.indexprs IS NULL
  ) THEN
    RAISE EXCEPTION 'Missing or invalid unique source order index for entitlements';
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
