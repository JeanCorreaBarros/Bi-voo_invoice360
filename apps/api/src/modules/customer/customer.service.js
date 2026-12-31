import { isFinalConsumer, missingCustomerData } from "../../lib/parties.js";
import { nitVariants } from "../../lib/priceList.js";
import { isOverdue, openInvoices } from "../invoices/accountsReceivable.service.js";

const CREDIT_DAYS = [0, 5, 10, 15, 30, 60, 90];
const isEmpty = (value) => value === null || value === "";

/** Lista de precios, cupo, plazo y recordatorios. Lo que no viene no se toca. */
export async function readTerms(db, body) {
  const data = {};
  if (body.priceListId !== undefined) {
    data.priceListId = body.priceListId || null;
    if (data.priceListId && !(await db.priceList.findUnique({ where: { id: String(data.priceListId) } }))) throw new Error("Esa lista de precios no existe");
  }
  if (body.creditLimit !== undefined) {
    const limit = isEmpty(body.creditLimit) ? null : Number(body.creditLimit);
    if (limit !== null && (!Number.isFinite(limit) || limit < 0 || limit > 999999999999)) throw new Error("El cupo de crédito no es un valor válido");
    data.creditLimit = limit;
  }
  if (body.creditDays !== undefined) {
    const days = isEmpty(body.creditDays) ? null : Number(body.creditDays);
    if (days !== null && !CREDIT_DAYS.includes(days)) throw new Error("Elige un plazo de la lista");
    data.creditDays = days;
  }
  if (body.noReminders !== undefined) data.noReminders = body.noReminders === true;
  return data;
}

/** Cuánto debe un cliente y cuánto le queda del cupo. */
export async function creditOf(db, { id, nit }) {
  if (!id && (!String(nit ?? "").trim() || isFinalConsumer(nit))) return null;
  const customer = await db.customer.findFirst({
    where: id ? { id: String(id) } : { active: true, nit: { in: nitVariants(nit) } },
    select: { id: true, name: true, nit: true, creditLimit: true, creditDays: true },
  });
  if (!customer) return null;
  const invoices = customer.nit ? await openInvoices(db, { orderReceiverNit: { in: nitVariants(customer.nit) } }) : [];
  const sum = (list) => Math.round(list.reduce((total, i) => total + i.balance, 0) * 100) / 100;
  const limit = customer.creditLimit === null ? null : Number(customer.creditLimit);
  const balance = sum(invoices);
  const late = invoices.filter(isOverdue);
  return {
    id: customer.id, name: customer.name, days: customer.creditDays, limit, balance,
    available: limit === null ? null : Math.round((limit - balance) * 100) / 100,
    overdue: sum(late), overdueCount: late.length,
  };
}

/** Con factura electrónica encendida, los datos que pide la DIAN son obligatorios. */
export const requiresFullData = async (db) => {
  const settings = await db.electronicInvoiceSettings.findFirst({ select: { mode: true } });
  return Boolean(settings) && settings.mode !== "NONE";
};

const assertComplete = async (db, customer) => {
  const missing = missingCustomerData(customer);
  if (missing.length && (await requiresFullData(db))) throw new Error(`Falta: ${missing.join(", ")}. La factura electrónica lo exige`);
};

// `quick`: la venta de mostrador no se detiene por estos datos; el cliente
// queda señalado en Clientes para completarlo después.
export const create = async (db, data, { quick = false } = {}) => {
  if (!quick) await assertComplete(db, data);
  return await db.customer.create({ data });
};

export const findAll = async (db) => {
  return await db.customer.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
  });
};

export const findById = async (db, id) => {
  return await db.customer.findUnique({
    where: { id },
  });
};

export const update = async (db, id, data) => {
  await assertComplete(db, { ...(await db.customer.findUnique({ where: { id } })), ...data });
  return await db.customer.update({
    where: { id },
    data,
  });
};

export const deleteCustomer = async (db, id) => {
  return await db.customer.update({
    where: { id },
    data: { active: false },
  });
};

export const deactivate = async (db, id) => {
  return await db.customer.update({
    where: { id },
    data: { active: false }
  });
};

export const activate = async (db, id) => {
  return await db.customer.update({
    where: { id },
    data: { active: true }
  });
};
