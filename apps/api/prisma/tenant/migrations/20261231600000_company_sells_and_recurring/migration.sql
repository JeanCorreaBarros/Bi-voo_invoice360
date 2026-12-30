-- Qué vende la empresa: BOTH, PRODUCTS o SERVICES. Las que ya existen quedan en ambos.
ALTER TABLE "CompanyProfile" ADD COLUMN "sells" VARCHAR(10) NOT NULL DEFAULT 'BOTH';

ALTER TYPE "RecurringFrequency" ADD VALUE IF NOT EXISTS 'QUARTERLY';
ALTER TYPE "RecurringFrequency" ADD VALUE IF NOT EXISTS 'SEMIANNUAL';

ALTER TABLE "recurring_invoice_templates" ADD COLUMN "customerId" TEXT,
ADD COLUMN "dayOfMonth" INTEGER,
ADD COLUMN "endsAt" TIMESTAMP(3),
ADD COLUMN "reteIvaPercent" DOUBLE PRECISION;
