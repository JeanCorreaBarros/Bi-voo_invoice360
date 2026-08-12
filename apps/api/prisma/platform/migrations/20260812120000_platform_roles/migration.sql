-- Roles y permisos para las cuentas de plataforma.

CREATE TABLE "PlatformRole" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "system" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformRole_code_key" ON "PlatformRole"("code");

ALTER TABLE "PlatformUser" ADD COLUMN "roleId" TEXT;

ALTER TABLE "PlatformUser" ADD CONSTRAINT "PlatformUser_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "PlatformRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
