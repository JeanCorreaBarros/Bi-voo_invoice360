-- Cuenta de ingresos por servicios. Los comprobantes que ya existen no cambian.
ALTER TABLE "AccountingSettings" ADD COLUMN "servicesAccountId" TEXT;
