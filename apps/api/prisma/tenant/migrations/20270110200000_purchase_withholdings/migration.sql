-- Retenciones que la empresa le hace al proveedor. Todo se agrega: las compras
-- que ya existen quedan sin retención y con el mismo saldo.
ALTER TABLE "Purchase"
  ADD COLUMN "retefuente" DOUBLE PRECISION NOT NULL DEFAULT 0, ADD COLUMN "reteica" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "reteiva" DOUBLE PRECISION NOT NULL DEFAULT 0, ADD COLUMN "withheld" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Vacío: se le sugiere el porcentaje de la empresa.
ALTER TABLE "Supplier" ADD COLUMN "retefuente" DOUBLE PRECISION, ADD COLUMN "reteica" DOUBLE PRECISION, ADD COLUMN "reteiva" DOUBLE PRECISION;

CREATE TABLE "withholding_settings" (
  "id" SERIAL PRIMARY KEY,
  "retefuente" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reteica" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reteiva" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "retefuenteBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reteicaBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reteivaBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
