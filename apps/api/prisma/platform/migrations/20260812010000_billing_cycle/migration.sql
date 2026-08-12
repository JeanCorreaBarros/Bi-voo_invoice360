-- El cobro pasa de un día del mes suelto a un ciclo (mensual/anual) anclado
-- a la fecha de suscripción de cada empresa.

CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'ANNUAL');

ALTER TABLE "Company" ADD COLUMN "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY';
ALTER TABLE "Company" DROP COLUMN "billingDay";

-- Las empresas ya registradas quedan ancladas a su fecha de alta: es la
-- referencia más razonable cuando nadie ha fijado todavía una suscripción.
UPDATE "Company" SET "subscribedAt" = "createdAt" WHERE "subscribedAt" IS NULL;
