import * as resolutionService from "./resolution.service.js";

export const create = async (req, res) => {
  try {
    const resolution = await resolutionService.create(req.db, req.body);

    res.status(201).json(resolution);
  } catch (error) {
    res.status(400).json({
      message: error.message,
    });
  }
};

export const findAll = async (req, res) => {
  try {
    const resolutions = await resolutionService.findAll(req.db);
    res.json(resolutions);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "No se pudieron cargar las numeraciones" });
  }
};

export const findById = async (req, res) => {
  try {
    const { id } = req.params;

    const resolution = await resolutionService.findById(req.db, id);

    if (!resolution) {
      return res.status(404).json({ message: "Esa numeración no existe" });
    }

    res.json(resolution);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "No se pudo cargar la numeración" });
  }
};

export const update = async (req, res) => {
  try {
    const { id } = req.params;

    const updated = await resolutionService.update(req.db, id, req.body);

    res.json(updated);
  } catch (error) {
    res.status(400).json({
      message: error.message,
    });
  }
};

export const remove = async (req, res) => {
  try {
    const { id } = req.params;

    await resolutionService.remove(req.db, id);

    res.json({ message: "Numeración desactivada" });
  } catch (error) {
    res.status(400).json({
      message: error.message,
    });
  }
};
