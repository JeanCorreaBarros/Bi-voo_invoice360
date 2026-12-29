-- Cantidades con 2 decimales (INTEGER -> DECIMAL conserva el valor exacto) y saldos iniciales. Solo amplía y agrega.
-- CreateEnum
CREATE TYPE "OpeningBalanceStatus" AS ENUM ('DRAFT', 'POSTED', 'UNDONE');

-- AlterEnum
ALTER TYPE "JournalEntrySource" ADD VALUE 'OPENING';

-- AlterTable
ALTER TABLE "InventoryMovement" ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "KitComponent" ALTER COLUMN "quantity" SET DEFAULT 1,
ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allowsDecimals" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "stock" SET DEFAULT 0,
ALTER COLUMN "stock" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "maxStock" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "minStock" SET DEFAULT 0,
ALTER COLUMN "minStock" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "ProductBatch" ALTER COLUMN "initialQuantity" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "dueDate" TIMESTAMP(3),
ADD COLUMN     "openingBalanceId" INTEGER;

-- AlterTable
ALTER TABLE "StockTransfer" ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "openingBalanceId" INTEGER;

-- CreateTable
CREATE TABLE "OpeningBalance" (
    "id" SERIAL NOT NULL,
    "status" "OpeningBalanceStatus" NOT NULL DEFAULT 'DRAFT',
    "cutoffDate" TIMESTAMP(3) NOT NULL,
    "fileName" TEXT,
    "data" JSONB NOT NULL,
    "summary" JSONB,
    "changes" JSONB,
    "journalEntryId" INTEGER,
    "createdById" TEXT,
    "createdByName" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedByName" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpeningBalance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Purchase_openingBalanceId_idx" ON "Purchase"("openingBalanceId");

-- CreateIndex
CREATE INDEX "invoices_openingBalanceId_idx" ON "invoices"("openingBalanceId");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_openingBalanceId_fkey" FOREIGN KEY ("openingBalanceId") REFERENCES "OpeningBalance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_openingBalanceId_fkey" FOREIGN KEY ("openingBalanceId") REFERENCES "OpeningBalance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBalance" ADD CONSTRAINT "OpeningBalance_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

