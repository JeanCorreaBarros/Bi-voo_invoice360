-- Cotizaciones, prefacturas y remisiones. Solo agrega tablas y una columna con valor por defecto.
-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "fromDeliveryNotes" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sales_documents" (
    "id" SERIAL NOT NULL,
    "type" VARCHAR(15) NOT NULL,
    "number" INTEGER NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "progress" VARCHAR(10) NOT NULL DEFAULT 'NONE',
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "customerId" TEXT,
    "customerName" VARCHAR(250) NOT NULL,
    "customerNit" VARCHAR(50) NOT NULL DEFAULT '',
    "customerAddress" TEXT NOT NULL DEFAULT '',
    "customerPhone" VARCHAR(50) NOT NULL DEFAULT '',
    "customerEmail" VARCHAR(250) NOT NULL DEFAULT '',
    "paymentTermDays" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "sellerId" TEXT,
    "warehouseId" TEXT,
    "deliveryAddress" TEXT,
    "carrier" VARCHAR(200),
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "sourceId" INTEGER,
    "cancelReason" TEXT,
    "emailedAt" TIMESTAMP(3),
    "emailedTo" VARCHAR(250),
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_document_lines" (
    "id" SERIAL NOT NULL,
    "documentId" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DECIMAL(14,2) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxPercent" DOUBLE PRECISION NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "sourceLineId" INTEGER,

    CONSTRAINT "sales_document_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_document_invoice_lines" (
    "id" SERIAL NOT NULL,
    "lineId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "quantity" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sales_document_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_documents_type_status_progress_idx" ON "sales_documents"("type", "status", "progress");

-- CreateIndex
CREATE INDEX "sales_documents_customerId_idx" ON "sales_documents"("customerId");

-- CreateIndex
CREATE INDEX "sales_documents_sourceId_idx" ON "sales_documents"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_documents_type_number_key" ON "sales_documents"("type", "number");

-- CreateIndex
CREATE INDEX "sales_document_lines_documentId_idx" ON "sales_document_lines"("documentId");

-- CreateIndex
CREATE INDEX "sales_document_lines_sourceLineId_idx" ON "sales_document_lines"("sourceLineId");

-- CreateIndex
CREATE INDEX "sales_document_invoice_lines_lineId_idx" ON "sales_document_invoice_lines"("lineId");

-- CreateIndex
CREATE INDEX "sales_document_invoice_lines_invoiceId_idx" ON "sales_document_invoice_lines"("invoiceId");

-- AddForeignKey
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "sales_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_lines" ADD CONSTRAINT "sales_document_lines_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "sales_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_lines" ADD CONSTRAINT "sales_document_lines_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_lines" ADD CONSTRAINT "sales_document_lines_sourceLineId_fkey" FOREIGN KEY ("sourceLineId") REFERENCES "sales_document_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_invoice_lines" ADD CONSTRAINT "sales_document_invoice_lines_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "sales_document_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_invoice_lines" ADD CONSTRAINT "sales_document_invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

