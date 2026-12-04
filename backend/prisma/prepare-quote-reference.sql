-- Prisma warns about adding a unique index even when the new nullable column
-- contains no data. Add this specific index explicitly before db push. PostgreSQL
-- rejects duplicate non-null references, so this cannot silently discard data.
-- On a fresh database db push will create the whole table instead.
DO $$
BEGIN
  IF to_regclass('"BuyForMeRequest"') IS NOT NULL THEN
    ALTER TABLE "BuyForMeRequest" ADD COLUMN IF NOT EXISTS "quoteReference" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "BuyForMeRequest_quoteReference_key"
      ON "BuyForMeRequest" ("quoteReference");
  END IF;
END $$;
