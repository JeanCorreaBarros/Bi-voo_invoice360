-- Retenciones descontadas del saldo de la factura. Las facturas que ya existen
-- quedan en 0: su saldo nunca las descontó y no se toca.
ALTER TABLE "invoices" ADD COLUMN "withheldAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "AccountingSettings" ADD COLUMN "retefuenteAccountId" TEXT,
ADD COLUMN "reteicaAccountId" TEXT,
ADD COLUMN "reteivaAccountId" TEXT;
