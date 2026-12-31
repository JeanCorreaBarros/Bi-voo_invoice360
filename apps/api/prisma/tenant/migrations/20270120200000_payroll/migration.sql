-- Nómina: empleados, contratos, novedades, liquidaciones y pagos. Solo agrega
-- tablas nuevas; no cambia nada de lo que ya existe.
-- AlterEnum
ALTER TYPE "JournalEntrySource" ADD VALUE IF NOT EXISTS 'PAYROLL';

-- CreateTable
CREATE TABLE "payroll_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "exoneration" VARCHAR(4) NOT NULL DEFAULT 'AUTO',
    "saturdayWorkday" BOOLEAN NOT NULL DEFAULT true,
    "pensionOnUnpaid" BOOLEAN NOT NULL DEFAULT true,
    "postEntries" BOOLEAN NOT NULL DEFAULT true,
    "accounts" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_rules" (
    "id" SERIAL NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "validFrom" DATE NOT NULL,
    "value" DECIMAL(14,4) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_employees" (
    "id" SERIAL NOT NULL,
    "documentType" VARCHAR(2) NOT NULL,
    "document" VARCHAR(30) NOT NULL,
    "firstName" VARCHAR(60) NOT NULL,
    "otherNames" VARCHAR(60),
    "lastName" VARCHAR(60) NOT NULL,
    "secondLastName" VARCHAR(60),
    "email" VARCHAR(250),
    "phone" VARCHAR(30),
    "address" VARCHAR(200),
    "city" VARCHAR(100),
    "department" VARCHAR(100),
    "municipalityCode" VARCHAR(5),
    "birthDate" DATE,
    "bankName" VARCHAR(80),
    "bankAccountType" VARCHAR(10),
    "bankAccount" VARCHAR(30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_contracts" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "type" VARCHAR(12) NOT NULL,
    "position" VARCHAR(120) NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "status" VARCHAR(8) NOT NULL DEFAULT 'ACTIVE',
    "frequency" VARCHAR(8) NOT NULL DEFAULT 'BIWEEKLY',
    "integral" BOOLEAN NOT NULL DEFAULT false,
    "weeklyHours" DECIMAL(5,2),
    "area" VARCHAR(8) NOT NULL DEFAULT 'ADMIN',
    "costCenterId" TEXT,
    "eps" VARCHAR(120),
    "pensionFund" VARCHAR(120),
    "pensionExempt" BOOLEAN NOT NULL DEFAULT false,
    "severanceFund" VARCHAR(120),
    "familyFund" VARCHAR(120),
    "riskClass" INTEGER NOT NULL DEFAULT 1,
    "transportAid" BOOLEAN NOT NULL DEFAULT true,
    "withholdingPercent" DECIMAL(6,2),
    "hasDependents" BOOLEAN NOT NULL DEFAULT false,
    "housingInterest" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "prepaidHealth" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingDate" DATE,
    "openingVacationDays" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "openingVacation" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingPrima" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingSeverance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingInterest" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_salaries" (
    "id" SERIAL NOT NULL,
    "contractId" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_salaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_novelties" (
    "id" SERIAL NOT NULL,
    "contractId" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "date" DATE NOT NULL,
    "endDate" DATE,
    "hours" DECIMAL(8,2),
    "days" DECIMAL(7,2),
    "amount" DECIMAL(14,2),
    "percent" DECIMAL(6,2),
    "priorDays" INTEGER NOT NULL DEFAULT 0,
    "note" VARCHAR(200),
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_novelties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_deductions" (
    "id" SERIAL NOT NULL,
    "contractId" INTEGER NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "beneficiary" VARCHAR(160),
    "beneficiaryNit" VARCHAR(30),
    "mode" VARCHAR(8) NOT NULL DEFAULT 'AMOUNT',
    "installment" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2),
    "startDate" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "method" "PaymentMethod",
    "bankAccountId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_deductions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" SERIAL NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "frequency" VARCHAR(8),
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "payDate" DATE NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'DRAFT',
    "excluded" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "final" JSONB,
    "rules" JSONB,
    "note" VARCHAR(200),
    "earned" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "deducted" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "employer" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "provision" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "userId" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "voidedBy" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_slips" (
    "id" SERIAL NOT NULL,
    "runId" INTEGER NOT NULL,
    "contractId" INTEGER NOT NULL,
    "person" JSONB NOT NULL,
    "basis" JSONB NOT NULL,
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "month" VARCHAR(7) NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "earned" DECIMAL(14,2) NOT NULL,
    "deducted" DECIMAL(14,2) NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "employer" DECIMAL(14,2) NOT NULL,
    "provision" DECIMAL(14,2) NOT NULL,
    "emailedAt" TIMESTAMP(3),
    "emailedTo" VARCHAR(250),
    "paymentId" INTEGER,

    CONSTRAINT "payroll_slips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_lines" (
    "id" SERIAL NOT NULL,
    "slipId" INTEGER NOT NULL,
    "side" VARCHAR(9) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "quantity" DECIMAL(8,2),
    "unit" VARCHAR(6),
    "percent" DECIMAL(8,4),
    "base" DECIMAL(14,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "noveltyId" INTEGER,
    "deductionId" INTEGER,

    CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_payments" (
    "id" SERIAL NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "runId" INTEGER,
    "month" VARCHAR(7),
    "target" VARCHAR(200),
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "extra" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "method" "PaymentMethod" NOT NULL,
    "bankAccountId" TEXT,
    "reference" VARCHAR(120),
    "detail" JSONB,
    "userId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_rules_key_validFrom_key" ON "payroll_rules"("key", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_employees_document_key" ON "payroll_employees"("document");

-- CreateIndex
CREATE INDEX "payroll_contracts_employeeId_idx" ON "payroll_contracts"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_salaries_contractId_validFrom_key" ON "payroll_salaries"("contractId", "validFrom");

-- CreateIndex
CREATE INDEX "payroll_novelties_contractId_date_idx" ON "payroll_novelties"("contractId", "date");

-- CreateIndex
CREATE INDEX "payroll_deductions_contractId_idx" ON "payroll_deductions"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_number_key" ON "payroll_runs"("number");

-- CreateIndex
CREATE INDEX "payroll_runs_toDate_idx" ON "payroll_runs"("toDate");

-- CreateIndex
CREATE INDEX "payroll_slips_contractId_month_idx" ON "payroll_slips"("contractId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_slips_runId_contractId_key" ON "payroll_slips"("runId", "contractId");

-- CreateIndex
CREATE INDEX "payroll_lines_slipId_idx" ON "payroll_lines"("slipId");

-- CreateIndex
CREATE INDEX "payroll_lines_noveltyId_idx" ON "payroll_lines"("noveltyId");

-- CreateIndex
CREATE INDEX "payroll_lines_deductionId_idx" ON "payroll_lines"("deductionId");

-- CreateIndex
CREATE INDEX "payroll_payments_kind_month_idx" ON "payroll_payments"("kind", "month");

-- CreateIndex
CREATE INDEX "payroll_payments_runId_idx" ON "payroll_payments"("runId");

-- AddForeignKey
ALTER TABLE "payroll_contracts" ADD CONSTRAINT "payroll_contracts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "payroll_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_salaries" ADD CONSTRAINT "payroll_salaries_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "payroll_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "payroll_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_deductions" ADD CONSTRAINT "payroll_deductions_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "payroll_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_slips" ADD CONSTRAINT "payroll_slips_runId_fkey" FOREIGN KEY ("runId") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_slips" ADD CONSTRAINT "payroll_slips_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "payroll_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_slips" ADD CONSTRAINT "payroll_slips_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payroll_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_slipId_fkey" FOREIGN KEY ("slipId") REFERENCES "payroll_slips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_noveltyId_fkey" FOREIGN KEY ("noveltyId") REFERENCES "payroll_novelties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_deductionId_fkey" FOREIGN KEY ("deductionId") REFERENCES "payroll_deductions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

