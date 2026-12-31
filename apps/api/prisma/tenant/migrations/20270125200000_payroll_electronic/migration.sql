-- Nómina electrónica, planilla de aportes, certificado 220.
-- AlterTable
ALTER TABLE "electronic_invoice_settings" ADD COLUMN     "payrollEnvironment" VARCHAR(12) NOT NULL DEFAULT 'TEST',
ADD COLUMN     "payrollPinAuthTag" TEXT,
ADD COLUMN     "payrollPinCiphertext" TEXT,
ADD COLUMN     "payrollPinIv" TEXT,
ADD COLUMN     "payrollProductionAt" TIMESTAMP(3),
ADD COLUMN     "payrollSoftwareId" VARCHAR(60),
ADD COLUMN     "payrollTestApprovedAt" TIMESTAMP(3),
ADD COLUMN     "payrollTestSetId" VARCHAR(60);

-- AlterTable
ALTER TABLE "dian_documents" ADD COLUMN     "payrollDocumentId" INTEGER;

-- AlterTable
ALTER TABLE "payroll_settings" ADD COLUMN     "arl" VARCHAR(120),
ADD COLUMN     "entityCodes" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "riskActivities" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "payroll_contracts" ADD COLUMN     "pensionReason" VARCHAR(12),
ADD COLUMN     "workMunicipalityCode" VARCHAR(5);

-- AlterTable
ALTER TABLE "payroll_deductions" ADD COLUMN     "destination" VARCHAR(4) NOT NULL DEFAULT 'FUND';

-- CreateTable
CREATE TABLE "payroll_documents" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "predecessorId" INTEGER,
    "consecutive" INTEGER,
    "number" VARCHAR(40) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "source" VARCHAR(6) NOT NULL DEFAULT 'BI360',
    "cune" VARCHAR(100),
    "issuedDay" DATE,
    "digest" VARCHAR(64) NOT NULL,
    "earned" DECIMAL(14,2) NOT NULL,
    "deducted" DECIMAL(14,2) NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_income_records" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "figures" JSONB NOT NULL DEFAULT '{}',
    "userId" TEXT,
    "emailedAt" TIMESTAMP(3),
    "emailedTo" VARCHAR(250),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_income_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_documents_consecutive_key" ON "payroll_documents"("consecutive");

-- CreateIndex
CREATE INDEX "payroll_documents_month_idx" ON "payroll_documents"("month");

-- CreateIndex
CREATE INDEX "payroll_documents_employeeId_month_idx" ON "payroll_documents"("employeeId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_income_records_employeeId_year_key" ON "payroll_income_records"("employeeId", "year");

-- CreateIndex
CREATE INDEX "dian_documents_payrollDocumentId_idx" ON "dian_documents"("payrollDocumentId");

-- AddForeignKey
ALTER TABLE "dian_documents" ADD CONSTRAINT "dian_documents_payrollDocumentId_fkey" FOREIGN KEY ("payrollDocumentId") REFERENCES "payroll_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_documents" ADD CONSTRAINT "payroll_documents_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "payroll_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_documents" ADD CONSTRAINT "payroll_documents_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "payroll_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_income_records" ADD CONSTRAINT "payroll_income_records_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "payroll_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
