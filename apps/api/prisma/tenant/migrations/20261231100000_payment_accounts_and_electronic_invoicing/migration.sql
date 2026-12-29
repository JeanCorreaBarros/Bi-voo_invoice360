-- Solo agrega columnas y tablas: no toca datos existentes.
ALTER TABLE "Customer" ADD COLUMN "documentType" VARCHAR(2),
ADD COLUMN "dv" VARCHAR(1),
ADD COLUMN "personType" VARCHAR(10),
ADD COLUMN "taxResponsibility" VARCHAR(60),
ADD COLUMN "city" TEXT,
ADD COLUMN "department" TEXT,
ADD COLUMN "municipalityCode" VARCHAR(5);

ALTER TABLE "Supplier" ADD COLUMN "documentType" VARCHAR(2),
ADD COLUMN "dv" VARCHAR(1),
ADD COLUMN "personType" VARCHAR(10),
ADD COLUMN "taxResponsibility" VARCHAR(60),
ADD COLUMN "city" TEXT,
ADD COLUMN "department" TEXT,
ADD COLUMN "municipalityCode" VARCHAR(5);

ALTER TABLE "CompanyProfile" ADD COLUMN "personType" VARCHAR(10),
ADD COLUMN "ciiu" VARCHAR(20),
ADD COLUMN "municipalityCode" VARCHAR(5),
ADD COLUMN "postalCode" VARCHAR(10),
ADD COLUMN "invoiceFooter" VARCHAR(500);

ALTER TABLE "resolutions" ADD COLUMN "resolutionNumber" VARCHAR(30),
ADD COLUMN "resolutionDate" DATE,
ADD COLUMN "validFrom" DATE,
ADD COLUMN "validTo" DATE,
ADD COLUMN "technicalKey" VARCHAR(120);

ALTER TABLE "BankAccount" ADD COLUMN "showOnInvoice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "holderName" VARCHAR(200),
ADD COLUMN "holderDocument" VARCHAR(30),
ADD COLUMN "paymentKey" VARCHAR(100);

ALTER TABLE "Payment" ADD COLUMN "bankAccountId" TEXT;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD COLUMN "resolutionInfo" VARCHAR(300),
ADD COLUMN "emailedAt" TIMESTAMP(3),
ADD COLUMN "emailedTo" VARCHAR(250);

CREATE TABLE "electronic_invoice_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mode" VARCHAR(20) NOT NULL DEFAULT 'NONE',
    "environment" VARCHAR(12) NOT NULL DEFAULT 'TEST',
    "softwareId" VARCHAR(60),
    "testSetId" VARCHAR(60),
    "pinCiphertext" TEXT,
    "pinIv" TEXT,
    "pinAuthTag" TEXT,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "electronic_invoice_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "electronic_documents" (
    "id" TEXT NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "number" VARCHAR(40),
    "cufe" VARCHAR(100),
    "detail" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "electronic_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "electronic_documents_invoiceId_createdAt_idx" ON "electronic_documents"("invoiceId", "createdAt");
ALTER TABLE "electronic_documents" ADD CONSTRAINT "electronic_documents_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
