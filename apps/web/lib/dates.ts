// Misma convención que apps/api/src/lib/dates.js: una fecha sin hora (o la
// medianoche UTC en la que queda guardada) es ESE día del calendario. Mostrarla
// con la hora del navegador la corría al día anterior en Colombia.
const TIME_ZONE = "America/Bogota"

/** Día calendario "AAAA-MM-DD" de una fecha guardada; el de hoy si no hay fecha. */
export function toDay(value?: string | Date | null): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = value ? new Date(value) : new Date()
  if (isNaN(date.getTime())) return ""
  const iso = date.toISOString()
  if (iso.endsWith("T00:00:00.000Z")) return iso.slice(0, 10)
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date)
}

export const today = () => toDay()

/** El mismo día escrito para leer: 31/12/2026, o con el formato que se pida. */
export function formatDay(value?: string | Date | null, options?: Intl.DateTimeFormatOptions, empty = "—"): string {
  const day = value ? toDay(value) : ""
  if (!day) return empty
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("es-CO", {
    ...(options ?? { day: "2-digit", month: "2-digit", year: "numeric" }), timeZone: "UTC",
  })
}
