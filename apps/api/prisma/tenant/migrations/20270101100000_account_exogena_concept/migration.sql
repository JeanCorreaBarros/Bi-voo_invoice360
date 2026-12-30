-- Concepto de información exógena con el que se reporta cada cuenta. Vacío: el
-- que propone el programa.
ALTER TABLE "Account" ADD COLUMN "exogenaConcept" VARCHAR(5);
