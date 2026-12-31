import * as customerService from "./customer.service.js";
import { partyData, partyError } from "../../lib/parties.js";

// El cupo, el plazo y la lista de precios los define quien maneja clientes, no
// quien crea uno al paso mientras vende.
const termsOf = (req) => (req.user.permissions.includes("customer.manage") ? customerService.readTerms(req.db, req.body) : {});

export const credit = async (req, res) => {
  try {
    res.json({ ok: true, data: await customerService.creditOf(req.db, req.query) });
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message });
  }
};

export const create = async (req, res) => {
  try {
    const customer = await customerService.create(req.db, { ...partyData(req.body), ...await termsOf(req) }, { quick: req.body.quick === true });
    res.status(201).json(customer);
  } catch (error) {
    res.status(400).json({ message: partyError(error, "cliente") });
  }
};

export const findAll = async (req, res) => {
  try {
    const customers = await customerService.findAll(req.db);
    res.json(customers);
  } catch (error) {
    res.status(500).json({ message: "Error fetching customers", error });
  }
};

export const requirements = async (req, res) => {
  try {
    res.json({ required: await customerService.requiresFullData(req.db) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const findById = async (req, res) => {
  try {
    const customer = await customerService.findById(req.db, req.params.id);

    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    res.json(customer);
  } catch (error) {
    res.status(500).json({ message: "Error fetching customer", error });
  }
};

export const update = async (req, res) => {
  try {
    const { id } = req.params;

    const customer = await customerService.update(req.db, id, { ...partyData(req.body), ...await termsOf(req) });

    res.json(customer);
  } catch (error) {
    res.status(400).json({ message: partyError(error, "cliente") });
  }
};


export const deleteCustomer = async (req, res) => {
  try {
    await customerService.deleteCustomer(req.db, req.params.id);
    res.json({ message: "Customer inactivated successfully" });
  } catch (error) {
    res.status(500).json({ message: "Error inactivating customer", error });
  }
};
export const deactivate = async (req, res) => {
  try {
    const { id } = req.params;

    const customer = await customerService.deactivate(req.db, id);

    res.json({
      ok: true,
      message: "Cliente desactivado correctamente",
      data: customer
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error.message
    });
  }
};

export const activate = async (req, res) => {
  try {
    const { id } = req.params;

    const customer = await customerService.activate(req.db, id);

    res.json({
      ok: true,
      message: "Cliente activado correctamente",
      data: customer
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error.message
    });
  }
};
