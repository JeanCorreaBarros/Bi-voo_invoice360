-- Tabla nueva: no toca datos existentes.
CREATE TABLE "ProductImport" (
    "id" SERIAL NOT NULL,
    "fileName" TEXT,
    "createdCount" INTEGER NOT NULL,
    "updatedCount" INTEGER NOT NULL,
    "changes" JSONB NOT NULL,
    "createdByName" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImport_pkey" PRIMARY KEY ("id")
);
