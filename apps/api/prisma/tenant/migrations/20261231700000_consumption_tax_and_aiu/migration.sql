-- Impuesto nacional al consumo y contratos con AIU. Todo se agrega: lo que ya
-- existe queda como IVA y no cambia de valor.
ALTER TABLE "Product" ADD COLUMN "taxKind" VARCHAR(10) NOT NULL DEFAULT 'IVA', ADD COLUMN "aiuConcept" VARCHAR(20);
CREATE UNIQUE INDEX "Product_aiuConcept_key" ON "Product"("aiuConcept");

ALTER TABLE "invoices" ADD COLUMN "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0, ADD COLUMN "aiu" JSONB;
ALTER TABLE "invoices_details" ADD COLUMN "taxKind" VARCHAR(10), ADD COLUMN "taxPercent" DOUBLE PRECISION;

ALTER TABLE "sales_documents" ADD COLUMN "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0, ADD COLUMN "aiu" JSONB;
ALTER TABLE "sales_document_lines" ADD COLUMN "taxKind" VARCHAR(10) NOT NULL DEFAULT 'IVA';

ALTER TABLE "recurring_invoice_templates" ADD COLUMN "aiu" JSONB;

ALTER TABLE "CreditNote" ADD COLUMN "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNoteDetail" ADD COLUMN "taxKind" VARCHAR(10), ADD COLUMN "taxPercent" DOUBLE PRECISION;
ALTER TABLE "DebitNote" ADD COLUMN "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "DebitNoteDetail" ADD COLUMN "taxKind" VARCHAR(10) NOT NULL DEFAULT 'IVA';

ALTER TABLE "Purchase" ADD COLUMN "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "PurchaseDetail" ADD COLUMN "taxKind" VARCHAR(10) NOT NULL DEFAULT 'IVA';

ALTER TABLE "AccountingSettings" ADD COLUMN "consumptionTaxAccountId" TEXT, ADD COLUMN "purchaseTaxToCost" BOOLEAN NOT NULL DEFAULT false;
