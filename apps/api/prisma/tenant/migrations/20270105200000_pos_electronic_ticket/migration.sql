-- Tiquete POS electrónico. Todo se agrega: mientras la empresa no lo habilite,
-- el punto de venta sigue igual y las ventas anteriores no cambian.
ALTER TABLE "PosSettings"
  ADD COLUMN "invoiceResolutionId" INTEGER REFERENCES "resolutions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "registerPlate" VARCHAR(40), ADD COLUMN "registerLocation" VARCHAR(120), ADD COLUMN "registerType" VARCHAR(60);

ALTER TABLE "dian_documents" ADD COLUMN "isContingency" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "electronic_invoice_settings"
  ADD COLUMN "posEnvironment" VARCHAR(12) NOT NULL DEFAULT 'TEST', ADD COLUMN "posSoftwareId" VARCHAR(60), ADD COLUMN "posTestSetId" VARCHAR(60),
  ADD COLUMN "posPinCiphertext" TEXT, ADD COLUMN "posPinIv" TEXT, ADD COLUMN "posPinAuthTag" TEXT, ADD COLUMN "posTestNumbering" JSONB,
  ADD COLUMN "posTestApprovedAt" TIMESTAMP(3), ADD COLUMN "posProductionAt" TIMESTAMP(3);
