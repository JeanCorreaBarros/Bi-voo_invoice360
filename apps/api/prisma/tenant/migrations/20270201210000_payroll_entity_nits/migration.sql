-- NIT de EPS, fondos, ARL y cajas, para la información exógena.
ALTER TABLE "payroll_settings" ADD COLUMN IF NOT EXISTS "entityNits" JSONB NOT NULL DEFAULT '{}';
