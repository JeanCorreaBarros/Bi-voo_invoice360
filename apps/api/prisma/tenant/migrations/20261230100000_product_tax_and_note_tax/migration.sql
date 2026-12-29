-- Solo columnas nuevas y opcionales: los registros existentes no cambian.
ALTER TABLE "Product" ADD COLUMN "taxPercent" DOUBLE PRECISION;
ALTER TABLE "PurchaseDetail" ADD COLUMN "taxPercent" DOUBLE PRECISION;
ALTER TABLE "CreditNote" ADD COLUMN "tax" DECIMAL(14,2);
ALTER TABLE "CreditNoteDetail" ADD COLUMN "tax" DOUBLE PRECISION;
ALTER TABLE "DebitNote" ADD COLUMN "tax" DECIMAL(14,2);
ALTER TABLE "DebitNoteDetail" ADD COLUMN "taxPercent" DOUBLE PRECISION;
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'CREDIT_NOTE';
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'DEBIT_NOTE';
