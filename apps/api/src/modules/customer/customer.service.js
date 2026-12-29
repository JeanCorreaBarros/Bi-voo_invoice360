import { missingCustomerData } from "../../lib/parties.js";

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
