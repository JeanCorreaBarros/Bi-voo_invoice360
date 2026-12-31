// Valores de ley de la nómina, cada uno con la fecha desde la que rige. Una
// nómina se liquida con los de su fecha: cuando cambie la norma se agrega un
// renglón y las anteriores no se mueven. La empresa puede agregar o corregir
// un valor (tabla payroll_rules); el suyo gana.

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** [clave, nombre, unidad, [[desde, valor]...]] */
export const VALUES = [
  ['minWage', 'Salario mínimo mensual', 'MONEY', [['2025-01-01', 1423500], ['2026-01-01', 1750905], ['2027-01-01', 1927746]]],
  ['transportAid', 'Auxilio de transporte mensual', 'MONEY', [['2025-01-01', 200000], ['2026-01-01', 249095], ['2027-01-01', 294254]]],
  ['uvt', 'UVT', 'MONEY', [['2025-01-01', 49799], ['2026-01-01', 52374], ['2027-01-01', 55673]]],
  // Ley 2101 de 2021. Las horas del mes son las de la semana × 5.
  ['weeklyHours', 'Horas de trabajo a la semana', 'NUMBER', [['2024-07-15', 46], ['2025-07-15', 44], ['2026-07-15', 42]]],
  ['overtimeDay', 'Hora extra diurna', 'PERCENT', [['2025-01-01', 25]]],
  ['overtimeNight', 'Hora extra nocturna', 'PERCENT', [['2025-01-01', 75]]],
  ['nightRate', 'Recargo nocturno', 'PERCENT', [['2025-01-01', 35]]],
  // Ley 2466 de 2025.
  ['sundayRate', 'Recargo de domingo o festivo', 'PERCENT', [['2025-01-01', 75], ['2025-07-01', 80], ['2026-07-01', 90], ['2027-07-01', 100]]],
  ['healthEmployer', 'Salud a cargo de la empresa', 'PERCENT', [['2025-01-01', 8.5]]],
  ['pensionEmployee', 'Pensión a cargo del trabajador', 'PERCENT', [['2025-01-01', 4]]],
  ['pensionEmployer', 'Pensión a cargo de la empresa', 'PERCENT', [['2025-01-01', 12]]],
  ['familyFund', 'Caja de compensación', 'PERCENT', [['2025-01-01', 4]]],
  ['icbf', 'ICBF', 'PERCENT', [['2025-01-01', 3]]],
  ['sena', 'SENA', 'PERCENT', [['2025-01-01', 2]]],
  // Artículo 114-1 del Estatuto Tributario, cambiado por la Ley 2646 de 2026.
  ['exemptLimit', 'Exoneración de aportes: hasta cuántos salarios mínimos', 'NUMBER', [['2025-01-01', 10], ['2027-01-01', 3]]],
  ['excessHealth', 'Salud de la empresa sobre lo que pase de la exoneración', 'PERCENT', [['2027-01-01', 15]]],
  ['excessIcbf', 'ICBF sobre lo que pase de la exoneración', 'PERCENT', [['2027-01-01', 5]]],
  ['excessSena', 'SENA sobre lo que pase de la exoneración', 'PERCENT', [['2027-01-01', 3]]],
  ['exemptIncomeUvt', 'Renta exenta del 25 %: tope mensual en UVT', 'NUMBER', [['2025-01-01', 65.8333], ['2027-01-01', 52.5]]],
  ['deductionsUvt', 'Tope mensual de deducciones y rentas exentas en UVT', 'NUMBER', [['2025-01-01', 111.6667], ['2027-01-01', 98.3333]]]
]

/** Tablas por tramos. `upTo` incluido; se aplica el primero que lo cubra. */
export const TABLES = {
  // Salud del trabajador, en salarios mínimos: sobre todo el ingreso base.
  healthEmployee: [
    ['2025-01-01', [[Infinity, 4]]],
    ['2027-01-01', [[3, 4], [4, 4.5], [10, 5.5], [20, 6], [Infinity, 6.5]]] // artículo 25 de la Ley 2646 de 2026
  ],
  // Fondo de solidaridad pensional, desde 4 salarios mínimos.
  solidarity: [
    ['2025-01-01', [[16, 1, true], [17, 1.2], [18, 1.4], [19, 1.6], [20, 1.8], [Infinity, 2]]],
    ['2027-04-01', [[7, 1.5, true], [11, 1.8], [19, 2.5], [20, 2.8], [Infinity, 3]]] // artículo 20 de la Ley 2381 de 2024
  ],
  // Artículo 383: [desde UVT, tarifa, UVT que se suman].
  withholding: [
    ['2025-01-01', [[0, 0, 0], [95, 19, 0], [150, 28, 10], [360, 33, 69], [640, 35, 162], [945, 37, 268], [2300, 39, 770]]],
    ['2027-01-01', [[0, 0, 0], [65, 9, 0], [95, 19, 3], [150, 28, 13], [360, 33, 72], [640, 35, 164], [945, 37, 271], [2300, 39, 772]]] // artículo 53 de la Ley 2646 de 2026
  ]
}

export const RISK_RATES = { 1: 0.522, 2: 1.044, 3: 2.436, 4: 4.35, 5: 6.96 }

const latest = (list, day) => list.reduce((found, item) => (item[0] <= day ? item : found), null)

/** Lector de normas de una empresa: `at(día)` da todos los valores de ese día. */
export function ruleBook(custom = []) {
  const byKey = new Map(VALUES.map(([key, , , list]) => {
    const own = custom.filter((r) => r.key === key).map((r) => [r.validFrom.toISOString().slice(0, 10), Number(r.value)])
    const base = list.filter(([from]) => !own.some(([o]) => o === from))
    return [key, [...base, ...own].sort((a, b) => a[0].localeCompare(b[0]))]
  }))
  const cache = new Map()
  return {
    at(day) {
      if (!DAY.test(day)) throw new Error('Fecha inválida')
      if (cache.has(day)) return cache.get(day)
      if (day < '2025-01-01') throw new Error('Bi360 liquida nóminas desde enero de 2025')
      const rules = { day }
      for (const [key, list] of byKey) rules[key] = latest(list, day)?.[1] ?? 0
      for (const [key, list] of Object.entries(TABLES)) rules[key] = latest(list, day)[1]
      cache.set(day, rules)
      return rules
    },
    history: (key) => byKey.get(key)
  }
}

export const healthRate = (rules, wages) => rules.healthEmployee.find(([upTo]) => wages <= upTo)[1]

export function solidarityRate(rules, wages) {
  if (wages < 4) return 0
  // El primer tramo termina «antes de»; los demás incluyen su tope.
  return rules.solidarity.find(([upTo, , open]) => (open ? wages < upTo : wages <= upTo))[1]
}

/** Retención del artículo 383 sobre una base mensual ya depurada, en pesos. */
export function withholdingOf(rules, taxable) {
  const uvts = taxable / rules.uvt
  const [from, rate, plus] = rules.withholding.reduce((found, row) => (uvts > row[0] ? row : found), [0, 0, 0])
  return ((uvts - from) * (rate / 100) + plus) * rules.uvt * (rate ? 1 : 0)
}
