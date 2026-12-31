// Conceptos de la nómina: cómo se llaman, quién los usa y cómo se calculan.

export const CONTRACT_TYPES = {
  INDEFINITE: 'Término indefinido', FIXED: 'Término fijo', WORK: 'Obra o labor',
  STUDY: 'Aprendiz en etapa de estudio', PRACTICE: 'Aprendiz en etapa práctica'
}
export const AREAS = { ADMIN: 'Administración', SALES: 'Ventas', PRODUCTION: 'Producción o servicios' }
export const FREQUENCIES = { BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' }
export const RUN_KINDS = { REGULAR: 'Nómina', PRIMA: 'Prima de servicios', SEVERANCE: 'Cesantías e intereses', FINAL: 'Liquidación de contrato' }

// Porcentaje de la hora ordinaria con las normas de ese día.
export const HOURS = {
  HED: ['Hora extra diurna', (r) => 100 + r.overtimeDay],
  HEN: ['Hora extra nocturna', (r) => 100 + r.overtimeNight],
  RN: ['Recargo nocturno', (r) => r.nightRate],
  HDF: ['Domingo o festivo sin día de descanso', (r) => 100 + r.sundayRate],
  RDF: ['Recargo de domingo o festivo con día de descanso', (r) => r.sundayRate],
  RNDF: ['Recargo nocturno de domingo o festivo', (r) => r.sundayRate + r.nightRate],
  HEDDF: ['Hora extra diurna de domingo o festivo', (r) => 100 + r.overtimeDay + r.sundayRate],
  HENDF: ['Hora extra nocturna de domingo o festivo', (r) => 100 + r.overtimeNight + r.sundayRate]
}
export const MONEY = {
  COMMISSION: 'Comisiones', BONUS: 'Bonificación que es salario', BONUS_NS: 'Bonificación o auxilio que no es salario', DISCOUNT: 'Otro descuento'
}
export const ABSENCES = {
  SICK: 'Incapacidad por enfermedad', ACCIDENT: 'Incapacidad por accidente de trabajo', MATERNITY: 'Licencia de maternidad o paternidad',
  PAID_LEAVE: 'Licencia o permiso pagado', UNPAID_LEAVE: 'Licencia no remunerada', ABSENCE: 'Falta sin justificar', SUSPENSION: 'Suspensión', VACATION: 'Vacaciones disfrutadas'
}
export const NOVELTIES = { ...Object.fromEntries(Object.entries(HOURS).map(([k, [name]]) => [k, name])), ...MONEY, ...ABSENCES, VACATION_CASH: 'Vacaciones pagadas en dinero' }

export const DEDUCTIONS = { LOAN: 'Préstamo o anticipo de la empresa', LIBRANZA: 'Libranza', EMBARGO: 'Embargo', VOLUNTARY: 'Pensión voluntaria o cuenta AFC', OTHER: 'Otro descuento fijo' }
// A dónde va el ahorro voluntario: cada uno tiene su casilla en el certificado 220.
export const DESTINATIONS = { FUND: 'Fondo de pensiones voluntarias', AFC: 'Cuenta AFC', AVC: 'Cuenta AVC', RAIS: 'Aporte extra a la pensión obligatoria' }
export const PENSION_REASONS = { RETIRED: 'Ya está pensionado', AGE: 'No está obligado por la edad', COMPLETE: 'Ya cumplió los requisitos para pensionarse', REFUND: 'Le devolvieron los aportes o le dieron la indemnización', FOREIGN: 'Es extranjero y no está obligado' }
// En qué orden se descuentan si no alcanza.
export const DEDUCTION_ORDER = ['EMBARGO', 'LIBRANZA', 'VOLUNTARY', 'LOAN', 'OTHER']

export const END_REASONS = {
  RESIGNATION: 'Renuncia', MUTUAL: 'Mutuo acuerdo', TERM: 'Terminó el plazo o la obra', JUST_CAUSE: 'Despido con justa causa',
  NO_CAUSE: 'Despido sin justa causa', TRIAL: 'Periodo de prueba', RETIREMENT: 'Pensión', DEATH: 'Fallecimiento'
}
// Los aportes que se pagan en la planilla, con su nombre.
export const CONTRIBUTIONS = {
  HEALTH: 'Salud', PENSION: 'Pensión', SOLIDARITY: 'Fondo de solidaridad pensional',
  HEALTH_ER: 'Salud', PENSION_ER: 'Pensión', ARL: 'Riesgos laborales (ARL)', FAMILY: 'Caja de compensación', ICBF: 'ICBF', SENA: 'SENA'
}
export const isApprentice = (type) => type === 'STUDY' || type === 'PRACTICE'
