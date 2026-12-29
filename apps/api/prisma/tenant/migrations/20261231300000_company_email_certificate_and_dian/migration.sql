-- Solo agrega columnas y tablas: no toca datos existentes.
ALTER TABLE "Product" ADD COLUMN     "taxExcluded" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "electronic_invoice_settings" ADD COLUMN     "certChain" TEXT,
ADD COLUMN     "certIssuer" TEXT,
ADD COLUMN     "certKeyAuthTag" TEXT,
ADD COLUMN     "certKeyCiphertext" TEXT,
ADD COLUMN     "certKeyIv" TEXT,
ADD COLUMN     "certNitMatches" BOOLEAN,
ADD COLUMN     "certOwner" TEXT,
ADD COLUMN     "certSerial" VARCHAR(60),
ADD COLUMN     "certUploadedAt" TIMESTAMP(3),
ADD COLUMN     "certValidFrom" TIMESTAMP(3),
ADD COLUMN     "certValidTo" TIMESTAMP(3),
ADD COLUMN     "fileNumber" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fileYear" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "productionAt" TIMESTAMP(3),
ADD COLUMN     "testApprovedAt" TIMESTAMP(3);

CREATE TABLE "email_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "email" VARCHAR(250) NOT NULL,
    "fromName" VARCHAR(120),
    "provider" VARCHAR(20) NOT NULL,
    "host" VARCHAR(250) NOT NULL,
    "port" INTEGER NOT NULL,
    "username" VARCHAR(250) NOT NULL,
    "passCiphertext" TEXT NOT NULL,
    "passIv" TEXT NOT NULL,
    "passAuthTag" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "dian_documents" (
    "id" SERIAL NOT NULL,
    "environment" VARCHAR(12) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "invoiceId" INTEGER,
    "creditNoteId" INTEGER,
    "debitNoteId" INTEGER,
    "number" VARCHAR(40) NOT NULL,
    "uuid" VARCHAR(100) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "trackId" VARCHAR(100),
    "statusCode" VARCHAR(10),
    "message" TEXT,
    "errors" JSONB,
    "fileName" VARCHAR(60) NOT NULL,
    "xml" TEXT NOT NULL,
    "responseXml" TEXT,
    "attachedXml" TEXT,
    "emailedAt" TIMESTAMP(3),
    "emailedTo" VARCHAR(250),
    "userId" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dian_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dian_documents_invoiceId_idx" ON "dian_documents"("invoiceId");

CREATE INDEX "dian_documents_creditNoteId_idx" ON "dian_documents"("creditNoteId");

CREATE INDEX "dian_documents_debitNoteId_idx" ON "dian_documents"("debitNoteId");

CREATE INDEX "dian_documents_isTest_createdAt_idx" ON "dian_documents"("isTest", "createdAt");

CREATE INDEX "dian_documents_uuid_idx" ON "dian_documents"("uuid");

ALTER TABLE "dian_documents" ADD CONSTRAINT "dian_documents_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "dian_documents" ADD CONSTRAINT "dian_documents_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "dian_documents" ADD CONSTRAINT "dian_documents_debitNoteId_fkey" FOREIGN KEY ("debitNoteId") REFERENCES "DebitNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

