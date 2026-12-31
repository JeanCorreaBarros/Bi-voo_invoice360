-- Gastos y servicios, cuentas por pagar, devoluciones al proveedor y órdenes de
-- compra. Todo se agrega: las compras y los pagos que ya existen no cambian.
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'PURCHASE_RETURN';

CREATE TABLE "purchase_orders" (
  "id" SERIAL PRIMARY KEY,
  "number" INTEGER NOT NULL,
  "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  "date" DATE NOT NULL,
  "expectedDate" DATE,
  "supplierId" TEXT REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "supplierName" TEXT NOT NULL,
  "supplierNit" TEXT,
  "note" TEXT,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL,
  "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL,
  "emailedAt" TIMESTAMP(3),
  "emailedTo" VARCHAR(250),
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "purchase_orders_number_key" ON "purchase_orders"("number");
CREATE INDEX "purchase_orders_supplierId_idx" ON "purchase_orders"("supplierId");

CREATE TABLE "purchase_order_lines" (
  "id" SERIAL PRIMARY KEY,
  "orderId" INTEGER NOT NULL REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(14,2) NOT NULL,
  "cost" DECIMAL(14,2) NOT NULL,
  "taxKind" VARCHAR(10) NOT NULL DEFAULT 'IVA',
  "taxPercent" DOUBLE PRECISION NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL,
  "total" DECIMAL(14,2) NOT NULL
);
CREATE INDEX "purchase_order_lines_orderId_idx" ON "purchase_order_lines"("orderId");

CREATE TABLE "recurring_expenses" (
  "id" SERIAL PRIMARY KEY,
  "name" VARCHAR(120) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "everyMonths" INTEGER NOT NULL DEFAULT 1,
  "dayOfMonth" INTEGER NOT NULL,
  "nextDate" DATE NOT NULL,
  "endsAt" DATE,
  "supplierId" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "data" JSONB NOT NULL,
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "Purchase"
  ADD COLUMN "kind" VARCHAR(10) NOT NULL DEFAULT 'GOODS',
  ADD COLUMN "category" VARCHAR(12),
  ADD COLUMN "note" TEXT,
  ADD COLUMN "credited" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "orderId" INTEGER REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "recurringExpenseId" INTEGER REFERENCES "recurring_expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Purchase_kind_idx" ON "Purchase"("kind");
CREATE INDEX "Purchase_orderId_idx" ON "Purchase"("orderId");

-- Los renglones de un gasto no llevan producto: dicen qué es y a qué cuenta va.
ALTER TABLE "PurchaseDetail"
  ALTER COLUMN "productId" DROP NOT NULL,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "accountId" TEXT,
  ADD COLUMN "costCenterId" TEXT,
  ADD COLUMN "orderLineId" INTEGER REFERENCES "purchase_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "PurchaseDetail_orderLineId_idx" ON "PurchaseDetail"("orderLineId");

-- Un pago puede ser de una compra o de un documento soporte a crédito, cubrir
-- varias facturas (`batchId`) y anularse sin borrarse.
ALTER TABLE "PurchasePayment"
  ALTER COLUMN "purchaseId" DROP NOT NULL,
  ADD COLUMN "supportDocumentId" INTEGER REFERENCES "SupportDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "kind" VARCHAR(10) NOT NULL DEFAULT 'PAYMENT',
  ADD COLUMN "batchId" VARCHAR(40),
  ADD COLUMN "bankAccountId" TEXT REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidedBy" TEXT;
CREATE INDEX "PurchasePayment_purchaseId_idx" ON "PurchasePayment"("purchaseId");
CREATE INDEX "PurchasePayment_supportDocumentId_idx" ON "PurchasePayment"("supportDocumentId");
CREATE INDEX "PurchasePayment_batchId_idx" ON "PurchasePayment"("batchId");

CREATE TABLE "purchase_returns" (
  "id" SERIAL PRIMARY KEY,
  "purchaseId" INTEGER NOT NULL REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "kind" VARCHAR(10) NOT NULL,
  "number" VARCHAR(40),
  "date" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "consumptionTax" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL,
  "retefuente" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reteica" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reteiva" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "status" VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "purchase_returns_purchaseId_idx" ON "purchase_returns"("purchaseId");

CREATE TABLE "purchase_return_lines" (
  "id" SERIAL PRIMARY KEY,
  "returnId" INTEGER NOT NULL REFERENCES "purchase_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "detailId" INTEGER NOT NULL REFERENCES "PurchaseDetail"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quantity" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX "purchase_return_lines_returnId_idx" ON "purchase_return_lines"("returnId");
CREATE INDEX "purchase_return_lines_detailId_idx" ON "purchase_return_lines"("detailId");

-- Porcentajes sugeridos para servicios, honorarios y arriendo.
ALTER TABLE "withholding_settings" ADD COLUMN "expenses" JSONB;
