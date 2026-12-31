import { today } from "@/lib/dates"

/** Nómina: lo que devuelve la API y cómo se llama cada cosa. */

export const CONTRACT_TYPES: [string, string][] = [["INDEFINITE", "Término indefinido"], ["FIXED", "Término fijo"], ["WORK", "Obra o labor"], ["STUDY", "Aprendiz en etapa de estudio"], ["PRACTICE", "Aprendiz en etapa práctica"]]
export const AREAS: [string, string][] = [["ADMIN", "Administración"], ["SALES", "Ventas"], ["PRODUCTION", "Producción o servicios"]]
export const FREQUENCIES: [string, string][] = [["BIWEEKLY", "Quincenal"], ["MONTHLY", "Mensual"]]
export const RISKS: [string, string][] = [["1", "Clase 1: oficina, comercio (0,522 %)"], ["2", "Clase 2: manufactura liviana (1,044 %)"], ["3", "Clase 3: talleres, fabricación (2,436 %)"], ["4", "Clase 4: transporte, vigilancia (4,35 %)"], ["5", "Clase 5: construcción, alturas (6,96 %)"]]
export const EMPLOYEE_DOCUMENTS = ["13", "22", "48", "47", "41", "12"]
export const END_REASONS: [string, string][] = [["RESIGNATION", "Renuncia"], ["MUTUAL", "Mutuo acuerdo"], ["TERM", "Terminó el plazo o la obra"], ["JUST_CAUSE", "Despido con justa causa"], ["NO_CAUSE", "Despido sin justa causa"], ["TRIAL", "Periodo de prueba"], ["RETIREMENT", "Pensión"], ["DEATH", "Fallecimiento"]]
export const NOVELTY_GROUPS: { name: string; list: [string, string][] }[] = [
  { name: "Horas extras y recargos", list: [["HED", "Hora extra diurna"], ["HEN", "Hora extra nocturna"], ["RN", "Recargo nocturno"], ["HDF", "Domingo o festivo sin día de descanso"], ["RDF", "Recargo de domingo o festivo con día de descanso"], ["RNDF", "Recargo nocturno de domingo o festivo"], ["HEDDF", "Hora extra diurna de domingo o festivo"], ["HENDF", "Hora extra nocturna de domingo o festivo"]] },
  { name: "Ausencias", list: [["VACATION", "Vacaciones disfrutadas"], ["SICK", "Incapacidad por enfermedad"], ["ACCIDENT", "Incapacidad por accidente de trabajo"], ["MATERNITY", "Licencia de maternidad o paternidad"], ["PAID_LEAVE", "Licencia o permiso pagado"], ["UNPAID_LEAVE", "Licencia no remunerada"], ["ABSENCE", "Falta sin justificar"], ["SUSPENSION", "Suspensión"]] },
  { name: "Pagos y descuentos de una vez", list: [["COMMISSION", "Comisiones"], ["BONUS", "Bonificación que es salario"], ["BONUS_NS", "Bonificación o auxilio que no es salario"], ["VACATION_CASH", "Vacaciones pagadas en dinero"], ["DISCOUNT", "Otro descuento"]] },
]
export const noveltyShape = (kind: string): "HOURS" | "ABSENCE" | "MONEY" | "DAYS" =>
  kind === "VACATION_CASH" ? "DAYS" : NOVELTY_GROUPS[0].list.some(([k]) => k === kind) ? "HOURS" : NOVELTY_GROUPS[1].list.some(([k]) => k === kind) ? "ABSENCE" : "MONEY"
export const DEDUCTIONS: [string, string][] = [["LOAN", "Préstamo o anticipo de la empresa"], ["LIBRANZA", "Libranza"], ["EMBARGO", "Embargo"], ["VOLUNTARY", "Pensión voluntaria o cuenta AFC"], ["OTHER", "Otro descuento fijo"]]
export const DESTINATIONS: [string, string][] = [["FUND", "Fondo de pensiones voluntarias"], ["AFC", "Cuenta AFC"], ["AVC", "Cuenta AVC"], ["RAIS", "Aporte extra a la pensión obligatoria"]]
export const PENSION_REASONS: [string, string][] = [["RETIRED", "Ya está pensionado"], ["AGE", "No está obligado por la edad"], ["COMPLETE", "Ya cumplió los requisitos para pensionarse"], ["REFUND", "Le devolvieron los aportes o le dieron la indemnización"], ["FOREIGN", "Es extranjero y no está obligado"]]

// Solo sugerencias: se puede escribir cualquier otra.
export const SUGGESTIONS = {
  eps: ["Sura", "Sanitas", "Nueva EPS", "Salud Total", "Compensar", "Famisanar", "Coosalud", "Mutual Ser", "Aliansalud", "SOS", "Comfenalco Valle", "Savia Salud", "Cajacopi", "Asmet Salud", "Emssanar", "Capital Salud"],
  pensionFund: ["Colpensiones", "Porvenir", "Protección", "Colfondos", "Skandia"],
  severanceFund: ["Porvenir", "Protección", "Colfondos", "Skandia", "Fondo Nacional del Ahorro"],
  familyFund: ["Compensar", "Colsubsidio", "Cafam", "Comfama", "Comfenalco", "Comfandi", "Comfamiliar", "Cajasan", "Combarranquilla", "Comfacauca", "Comfaboy", "Cofrem"],
  bankName: ["Bancolombia", "Davivienda", "Banco de Bogotá", "BBVA", "Banco de Occidente", "Banco Popular", "AV Villas", "Banco Caja Social", "Banco Agrario", "Scotiabank Colpatria", "Itaú", "Banco Falabella", "Nequi", "Daviplata", "Nu", "Lulo Bank"],
}

export type Contract = {
  id: number; type: string; typeName: string; position: string; status: "ACTIVE" | "ENDED"; startDay: string; endDay: string | null; frequency: string; integral: boolean; weeklyHours: number | null
  area: string; costCenterId: string | null; eps: string | null; pensionFund: string | null; pensionExempt: boolean; pensionReason: string | null; workMunicipalityCode: string | null; severanceFund: string | null; familyFund: string | null; riskClass: number; transportAid: boolean
  withholdingPercent: number | null; hasDependents: boolean; housingInterest: number; prepaidHealth: number
  openingDay: string | null; openingVacationDays: number; openingVacation: number; openingPrima: number; openingSeverance: number; openingInterest: number
  salary: number; salaries: { id: number; day: string; amount: number }[]
}
export type Employee = {
  id: number; name: string; documentType: string; document: string; firstName: string; otherNames: string | null; lastName: string; secondLastName: string | null
  email: string | null; phone: string | null; address: string | null; city: string | null; department: string | null; municipalityCode: string | null; birthDate: string | null
  bankName: string | null; bankAccountType: string | null; bankAccount: string | null
}
export type EmployeeRow = Employee & { active: boolean; contract: Contract | null }
export type EmployeeDetail = Employee & {
  contracts: (Contract & { hasSlips: boolean; vacationDays: number; provisions: { prima: number; severance: number; interest: number; vacation: number } })[]
  slips: { id: number; runId: number; number: number; kind: string; from: string; to: string; payDay: string; earned: number; deducted: number; net: number; paid: boolean }[]
}
export type Options = {
  rules: { minWage: number; transportAid: number }; costCenters: { id: string; name: string }[]; banks: { id: string; name: string }[]
  contracts: { id: number; employeeId: number; name: string; document: string; position: string; type: string; integral: boolean; frequency: string; startDay: string; endDay: string | null }[]
}
export type Run = {
  id: number; number: number; kind: "REGULAR" | "PRIMA" | "SEVERANCE" | "FINAL"; kindName: string; name: string; from: string; to: string; payDay: string; status: "DRAFT" | "APPROVED" | "VOID"; note: string | null
  earned: number; deducted: number; net: number; employer: number; provision: number
}
export type RunRow = Run & { people: number; person: string | null; pending: number }
export type SlipLine = { id: number; side: "EARN" | "DEDUCT" | "EMPLOYER" | "PROVISION" | "FUND"; code: string; name: string; quantity: number | null; unit: string | null; percent: number | null; base: number | null; amount: number }
export type Slip = {
  id: number; contractId: number; person: { name: string; document: string; position: string; salary: number }; warnings: string[]; days: number; earned: number; deducted: number; net: number; employer: number; provision: number
  email: string | null; emailedAt: string | null; emailedTo: string | null; paymentId: number | null; paidDay: string | null; lines: SlipLine[]
}
export type RunDetail = Run & {
  final: { reasonName: string } | null; rules: { minWage: number; transportAid: number; uvt: number; exonerated: boolean } | null; createdBy: string | null; approvedBy: string | null; voidedBy: string | null; approvedAt: string | null; voidedAt: string | null; createdAt: string
  skipped: { contractId: number; name: string }[]; problem: string | null; manual: { id: string; type: string; number: number; value: number }[]; canEmail: boolean; slips: Slip[]
}
export const RUN_STATUS = { DRAFT: ["amber", "Borrador"], APPROVED: ["green", "Aprobada"], VOID: ["red", "Anulada"] } as const
/** El mes que terminó: el que se reporta y se paga. */
export const lastMonth = () => { const [year, month] = today().split("-").map(Number); return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7) }
export const monthName = (month: string) => { const name = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("es-CO", { month: "long", year: "numeric" }); return name.charAt(0).toUpperCase() + name.slice(1) }
export const quantityText = (l: SlipLine) => (!l.quantity ? "" : `${l.quantity.toLocaleString("es-CO")} ${l.unit === "HOUR" ? (l.quantity === 1 ? "hora" : "horas") : l.quantity === 1 ? "día" : "días"}`)
export const errorText = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")
