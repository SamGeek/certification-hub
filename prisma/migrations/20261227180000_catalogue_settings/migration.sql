CREATE TABLE "catalogue_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "default_price_minor" BIGINT,
    "default_currency" CHAR(3),

    CONSTRAINT "catalogue_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "catalogue_settings_singleton_id_check" CHECK ("id" = 1),
    CONSTRAINT "catalogue_settings_price_currency_check" CHECK (
        ("default_price_minor" IS NULL AND "default_currency" IS NULL)
        OR ("default_price_minor" IS NOT NULL AND "default_currency" IS NOT NULL)
    ),
    CONSTRAINT "catalogue_settings_default_price_minor_check" CHECK (
        "default_price_minor" IS NULL OR "default_price_minor" >= 0
    )
);
