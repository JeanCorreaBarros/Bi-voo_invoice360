-- Facturas electrónicas que envían los proveedores y los avisos que se le
-- mandan a la DIAN sobre ellas (acuse, recibo, aceptación o reclamo).
CREATE TABLE "received_invoices" (
  "id" SERIAL PRIMARY KEY,
  "cufe" VARCHAR(96) NOT NULL,
  "kind" VARCHAR(12) NOT NULL DEFAULT 'INVOICE',
  "number" VARCHAR(40) NOT NULL,
  "supplierNit" VARCHAR(20) NOT NULL,
  "supplierName" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "dueDate" DATE,
  "isCredit" BOOLEAN NOT NULL DEFAULT false,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL,
  "total" DECIMAL(14,2) NOT NULL,
  "validated" BOOLEAN NOT NULL DEFAULT false,
  "data" JSONB NOT NULL,
  "xml" TEXT NOT NULL,
  "purchaseId" INTEGER REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "received_invoices_cufe_key" ON "received_invoices"("cufe");
CREATE INDEX "received_invoices_purchaseId_idx" ON "received_invoices"("purchaseId");

CREATE TABLE "received_invoice_events" (
  "id" SERIAL PRIMARY KEY,
  "receivedInvoiceId" INTEGER NOT NULL REFERENCES "received_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "code" VARCHAR(3) NOT NULL,
  "claimCode" VARCHAR(2),
  "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
  "external" BOOLEAN NOT NULL DEFAULT false,
  "number" VARCHAR(40),
  "cude" VARCHAR(96),
  "fileName" VARCHAR(60),
  "xml" TEXT,
  "responseXml" TEXT,
  "message" TEXT,
  "errors" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "person" JSONB,
  "userId" TEXT,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "received_invoice_events_receivedInvoiceId_idx" ON "received_invoice_events"("receivedInvoiceId");

-- Los avisos se encienden aparte. Sin software propio usan el de facturas.
ALTER TABLE "electronic_invoice_settings"
  ADD COLUMN "eventEnvironment" VARCHAR(12) NOT NULL DEFAULT 'TEST',
  ADD COLUMN "eventSoftwareId" VARCHAR(60),
  ADD COLUMN "eventPinCiphertext" TEXT,
  ADD COLUMN "eventPinIv" TEXT,
  ADD COLUMN "eventPinAuthTag" TEXT,
  ADD COLUMN "eventProductionAt" TIMESTAMP(3);
