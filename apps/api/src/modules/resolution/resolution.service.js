import { formatDay } from "../../lib/dates.js";

const KINDS = ["INVOICE", "SUPPORT", "POS"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function resolutionData(body) {
  const data = {};
  if (body.prefix !== undefined) {
    data.prefix = String(body.prefix ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{1,10}$/.test(data.prefix)) throw new Error("El prefijo solo lleva letras y números, sin espacios");
  }
  for (const key of ["fromNumber", "toNumber"]) {
    if (body[key] === undefined) continue;
    data[key] = Number(body[key]);
    if (!Number.isInteger(data[key]) || data[key] < 1) throw new Error("El rango de numeración no es válido");
  }
  for (const key of ["resolutionNumber", "technicalKey"]) {
    if (body[key] !== undefined) data[key] = String(body[key] ?? "").trim() || null;
  }
  for (const key of ["resolutionDate", "validFrom", "validTo"]) {
    if (body[key] === undefined) continue;
    const day = String(body[key] ?? "").slice(0, 10);
    if (day && !DAY.test(day)) throw new Error("Hay una fecha que no es válida");
    data[key] = day ? new Date(`${day}T00:00:00.000Z`) : null;
  }
  if (typeof body.active === "boolean") data.active = body.active;
  return data;
}

function assertCoherent(resolution) {
  if (resolution.toNumber < resolution.fromNumber) throw new Error("El número final debe ser mayor que el inicial");
  if (resolution.currentNumber > resolution.toNumber) {
    throw new Error(`Ya vas en el número ${resolution.currentNumber}: el rango no puede terminar antes`);
  }
  if (resolution.validFrom && resolution.validTo && resolution.validTo < resolution.validFrom) {
    throw new Error("La vigencia termina antes de empezar");
  }
}

const friendly = (error) => (error.code === "P2002" ? new Error("Ya existe una numeración con ese prefijo") : error);

/** Texto que va impreso en la factura. Sin número de la DIAN no se imprime nada. */
export const resolutionText = (r) => {
  if (!r?.resolutionNumber) return null;
  return [
    `Autorización de numeración DIAN No. ${r.resolutionNumber}`,
    r.resolutionDate && `del ${formatDay(r.resolutionDate)}`,
    `prefijo ${r.prefix} del ${r.fromNumber} al ${r.toNumber}`,
    r.validTo && `vigente hasta ${formatDay(r.validTo)}`,
  ].filter(Boolean).join(", ");
};

export const create = async (db, body) => {
  const data = resolutionData(body);
  if (!data.prefix || !data.fromNumber || !data.toNumber) throw new Error("Escribe el prefijo y el rango de numeración");
  data.currentNumber = data.fromNumber - 1; // la primera factura usa el número inicial
  if (KINDS.includes(body.kind)) data.kind = body.kind;
  assertCoherent(data);
  try {
    return await db.resolution.create({ data });
  } catch (error) { throw friendly(error); }
};

export const findAll = async (db) => {
  return await db.resolution.findMany({
    orderBy: { id: "desc" },
  });
};

export const findById = async (db, id) => {
  return await db.resolution.findUnique({
    where: { id: Number(id) },
  });
};

export const update = async (db, id, body) => {
  const current = await findById(db, id);
  if (!current) throw new Error("Esa numeración no existe");
  // El prefijo que ya tenía no se revisa: puede venir de antes con otro formato.
  const { prefix, ...rest } = body;
  const data = resolutionData(prefix === current.prefix ? rest : body);
  if (data.prefix && data.prefix !== current.prefix && current.currentNumber > 0) {
    throw new Error("Ya hay documentos con ese prefijo: crea una numeración nueva");
  }
  if (KINDS.includes(body.kind) && body.kind !== current.kind) {
    // Con números ya usados, cambiarle el uso dejaría documentos de dos clases con el mismo prefijo.
    if (current.currentNumber >= current.fromNumber) throw new Error("Ya hay documentos con esa numeración: no se le puede cambiar el uso");
    data.kind = body.kind;
  }
  assertCoherent({ ...current, ...data });
  try {
    return await db.resolution.update({ where: { id: current.id }, data });
  } catch (error) { throw friendly(error); }
};

export const remove = async (db, id) => {
  return await db.resolution.update({
    where: { id: Number(id) },
    data: { active: false },
  });
};
