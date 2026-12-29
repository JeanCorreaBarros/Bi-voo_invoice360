-- Amplía los valores de factura: con DECIMAL(10,2) el tope era 99.999.999,99
-- y una factura mayor fallaba al guardarse. Solo aumenta la precisión (misma
-- escala): no se pierde ni se redondea ningún dato existente.
ALTER TABLE "invoices"
  ALTER COLUMN "orderAmountPaid" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderSubtotalBeforeTax" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderTotalAmountDue" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderTotalBeforeTax" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderTotalDesc" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderTotalTax" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "reteica" SET DATA TYPE DECIMAL(17,5),
  ALTER COLUMN "reteiva" SET DATA TYPE DECIMAL(17,5);

ALTER TABLE "invoices_details"
  ALTER COLUMN "orderItemQuantity" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderItemPrice" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderItemIva" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderItemDesc" SET DATA TYPE DECIMAL(14,2),
  ALTER COLUMN "orderItemFinalAmount" SET DATA TYPE DECIMAL(14,2);
