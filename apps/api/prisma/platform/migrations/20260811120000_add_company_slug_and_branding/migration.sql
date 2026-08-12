-- Subdominio de acceso + branding del login, y directorio de usuarios
-- con clave compuesta (email, companyId).

-- ---------------------------------------------------------------
-- Company: slug + branding
-- ---------------------------------------------------------------

ALTER TABLE "Company" ADD COLUMN "slug" TEXT;
ALTER TABLE "Company" ADD COLUMN "appName" TEXT;
ALTER TABLE "Company" ADD COLUMN "logoUrl" TEXT;
ALTER TABLE "Company" ADD COLUMN "primaryColor" TEXT;

-- Backfill del slug para las empresas ya registradas: se deriva de la razón
-- social. Postgres sin la extensión unaccent no sabe quitar tildes, así que
-- los acentos caen en el mismo reemplazo que el resto de no-alfanuméricos;
-- el resultado es válido aunque no siempre bonito, y el SUPER_ADMIN puede
-- corregirlo desde el panel.
UPDATE "Company"
SET "slug" = trim(both '-' from regexp_replace(lower("businessName"), '[^a-z0-9]+', '-', 'g'));

-- Razones sociales que quedaron vacías (solo símbolos/acentos) o chocan con
-- un nombre reservado: se les da un slug derivado del id.
UPDATE "Company"
SET "slug" = 'empresa-' || substr(replace("id", '-', ''), 1, 6)
WHERE "slug" IS NULL
   OR length("slug") < 3
   OR "slug" IN ('www', 'api', 'app', 'admin', 'auth', 'static', 'assets', 'cdn', 'mail', 'public');

-- Desempate de slugs repetidos: la primera empresa creada se queda con el
-- slug limpio, las siguientes reciben sufijo -2, -3...
UPDATE "Company" AS c
SET "slug" = c."slug" || '-' || d.rn
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "slug" ORDER BY "createdAt", "id") AS rn
  FROM "Company"
) AS d
WHERE c."id" = d."id" AND d.rn > 1;

ALTER TABLE "Company" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

-- ---------------------------------------------------------------
-- TenantUserDirectory: PK (email) -> PK (email, companyId)
-- ---------------------------------------------------------------

ALTER TABLE "TenantUserDirectory" DROP CONSTRAINT "TenantUserDirectory_pkey";
ALTER TABLE "TenantUserDirectory" ADD CONSTRAINT "TenantUserDirectory_pkey" PRIMARY KEY ("email", "companyId");

-- El login busca por email cuando no hay subdominio que desambigüe.
CREATE INDEX "TenantUserDirectory_email_idx" ON "TenantUserDirectory"("email");
