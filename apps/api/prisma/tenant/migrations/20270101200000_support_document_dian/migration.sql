-- Documento soporte ante la DIAN. Todo se agrega: los documentos que ya existen
-- quedan como borradores sin número y no cambian de valor.
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'SUPPORT_DOCUMENT';
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'SUPPORT_ADJUSTMENT';

ALTER TABLE "Supplier" ADD COLUMN "postalCode" VARCHAR(10), ADD COLUMN "country" VARCHAR(2);
ALTER TABLE "resolutions" ADD COLUMN "kind" VARCHAR(10) NOT NULL DEFAULT 'INVOICE';

ALTER TABLE "SupportDocument"
  ADD COLUMN "supplierId" TEXT REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "purchaseId" INTEGER REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "prefix" VARCHAR(10), ADD COLUMN "number" INTEGER, ADD COLUMN "resolutionInfo" TEXT,
  ADD COLUMN "isCredit" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "paymentMethod" VARCHAR(3) NOT NULL DEFAULT '10', ADD COLUMN "dueDate" DATE,
  ADD COLUMN "note" TEXT, ADD COLUMN "expenseAccountId" TEXT,
  ADD COLUMN "retefuente" DOUBLE PRECISION NOT NULL DEFAULT 0, ADD COLUMN "reteica" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "reteiva" DOUBLE PRECISION NOT NULL DEFAULT 0, ADD COLUMN "withheld" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "dianStatus" VARCHAR(12) NOT NULL DEFAULT 'NOT_SENT', ADD COLUMN "cuds" VARCHAR(100);
CREATE UNIQUE INDEX "SupportDocument_prefix_number_key" ON "SupportDocument"("prefix", "number");
CREATE INDEX "SupportDocument_supplierId_idx" ON "SupportDocument"("supplierId");
CREATE INDEX "SupportDocument_purchaseId_idx" ON "SupportDocument"("purchaseId");

ALTER TABLE "SupportDocumentDetail" ADD COLUMN "taxKind" VARCHAR(10), ADD COLUMN "taxPercent" DOUBLE PRECISION, ADD COLUMN "tax" DOUBLE PRECISION;

CREATE TABLE "SupportAdjustment" (
  "id" SERIAL PRIMARY KEY,
  "supportDocumentId" INTEGER NOT NULL REFERENCES "SupportDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reasonCode" VARCHAR(2) NOT NULL,
  "reason" TEXT NOT NULL,
  "subtotal" DOUBLE PRECISION NOT NULL,
  "tax" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL,
  "retefuente" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reteica" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reteiva" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SupportAdjustment_supportDocumentId_idx" ON "SupportAdjustment"("supportDocumentId");
CREATE TABLE "SupportAdjustmentDetail" (
  "id" SERIAL PRIMARY KEY,
  "adjustmentId" INTEGER NOT NULL REFERENCES "SupportAdjustment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "detailId" INTEGER NOT NULL REFERENCES "SupportDocumentDetail"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" DOUBLE PRECISION NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  "total" DOUBLE PRECISION NOT NULL,
  "tax" DOUBLE PRECISION NOT NULL DEFAULT 0
);
CREATE INDEX "SupportAdjustmentDetail_adjustmentId_idx" ON "SupportAdjustmentDetail"("adjustmentId");

ALTER TABLE "dian_documents" ALTER COLUMN "kind" TYPE VARCHAR(20),
  ADD COLUMN "supportDocumentId" INTEGER REFERENCES "SupportDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "supportAdjustmentId" INTEGER REFERENCES "SupportAdjustment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "dian_documents_supportDocumentId_idx" ON "dian_documents"("supportDocumentId");
CREATE INDEX "dian_documents_supportAdjustmentId_idx" ON "dian_documents"("supportAdjustmentId");

ALTER TABLE "electronic_invoice_settings"
  ADD COLUMN "supportEnvironment" VARCHAR(12) NOT NULL DEFAULT 'TEST', ADD COLUMN "supportSoftwareId" VARCHAR(60), ADD COLUMN "supportTestSetId" VARCHAR(60),
  ADD COLUMN "supportPinCiphertext" TEXT, ADD COLUMN "supportPinIv" TEXT, ADD COLUMN "supportPinAuthTag" TEXT, ADD COLUMN "supportTestNumbering" JSONB,
  ADD COLUMN "supportTestApprovedAt" TIMESTAMP(3), ADD COLUMN "supportProductionAt" TIMESTAMP(3);

ALTER TABLE "AccountingSettings"
  ADD COLUMN "supportExpenseAccountId" TEXT, ADD COLUMN "retefuentePayableAccountId" TEXT,
  ADD COLUMN "reteicaPayableAccountId" TEXT, ADD COLUMN "reteivaPayableAccountId" TEXT;
