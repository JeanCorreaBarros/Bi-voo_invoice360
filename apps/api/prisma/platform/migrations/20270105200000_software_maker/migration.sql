-- Fabricante del programa: la DIAN lo exige en cada tiquete POS electrónico.
CREATE TABLE "software_maker" (
  "id" INTEGER NOT NULL DEFAULT 1 PRIMARY KEY,
  "personName" VARCHAR(120) NOT NULL,
  "companyName" VARCHAR(160) NOT NULL,
  "nit" VARCHAR(20) NOT NULL,
  "softwareName" VARCHAR(80) NOT NULL,
  "updatedBy" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
