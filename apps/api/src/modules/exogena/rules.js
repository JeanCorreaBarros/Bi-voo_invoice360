// Reglas de la información exógena nacional. Resolución DIAN 000227 de 2025,
// Título 3, con las modificaciones 000233 y 000237 de 2025 y 000033 de 2026.
// Las versiones son las del año gravable 2026, que se presenta en 2027.

export const FORMAT_YEAR = 2026
export const UVT = { 2025: 49799, 2026: 52374 }

/** Pagos (1001) por debajo de 3 UVT y saldos (1008 y 1009) por debajo de 12 van juntos. */
export const SMALL_PAYMENT_UVT = 3
export const SMALL_BALANCE_UVT = 12

const column = (key, label, type = 'text') => ({ key, label, type })
const concept = column('concept', 'Concepto')
const person = (dv = true) => [
  column('documentType', 'Tipo de documento'), column('id', 'Número de identificación'), ...(dv ? [column('dv', 'DV')] : []),
  column('lastName1', 'Primer apellido'), column('lastName2', 'Segundo apellido'), column('firstName', 'Primer nombre'), column('otherNames', 'Otros nombres'),
  column('company', 'Razón social')
]
const place = [column('address', 'Dirección'), column('department', 'Código departamento'), column('municipality', 'Código municipio')]
const country = column('country', 'País')
const money = (key, label) => column(key, label, 'money')

export const FORMATS = [
  {
    code: '1001', version: 11, name: 'Pagos y retenciones practicadas', columns: [
      concept, ...person(false), ...place, country,
      money('deductible', 'Pago deducible'), money('nonDeductible', 'Pago no deducible'),
      money('ivaCost', 'IVA mayor valor del costo, deducible'), money('ivaCostNon', 'IVA mayor valor del costo, no deducible'),
      money('withheldIncome', 'Retención practicada renta'), money('assumedIncome', 'Retención asumida renta'),
      money('withheldIva', 'Retención IVA a responsables'), money('withheldIvaForeign', 'Retención IVA a no residentes')
    ]
  },
  { code: '1003', version: 7, name: 'Retenciones que te practicaron', columns: [concept, ...person(), ...place, money('base', 'Base de la retención'), money('withheld', 'Retención que te practicaron')] },
  { code: '1005', version: 9, name: 'IVA descontable', columns: [...person(), money('iva', 'IVA descontable'), money('ivaReturns', 'IVA de devoluciones en ventas')] },
  { code: '1006', version: 8, name: 'IVA generado e impuesto al consumo', columns: [...person(), money('iva', 'IVA generado'), money('ivaReturns', 'IVA recuperado en devoluciones en compras'), money('consumption', 'Impuesto al consumo')] },
  { code: '1007', version: 9, name: 'Ingresos recibidos', columns: [concept, ...person(false), country, money('income', 'Ingresos brutos recibidos'), money('returns', 'Devoluciones, rebajas y descuentos')] },
  { code: '1008', version: 7, name: 'Cuentas por cobrar al 31 de diciembre', columns: [concept, ...person(), ...place, country, money('balance', 'Saldo al 31 de diciembre')] },
  { code: '1009', version: 7, name: 'Cuentas por pagar al 31 de diciembre', columns: [concept, ...person(), ...place, country, money('balance', 'Saldo al 31 de diciembre')] }
]

// Los conceptos de una empresa corriente. Los de fondos, aseguradoras, minería
// o fiducias no salen de una contabilidad como esta.
export const CONCEPTS = {
  1001: {
    5002: 'Honorarios', 5003: 'Comisiones', 5004: 'Servicios', 5005: 'Arrendamientos', 5006: 'Intereses y rendimientos causados', 5063: 'Intereses y rendimientos pagados',
    5007: 'Compra de activos movibles (mercancía)', 5008: 'Compra de activos fijos', 5010: 'Aportes parafiscales: SENA, ICBF y cajas', 5011: 'Aportes a EPS y riesgos laborales',
    5012: 'Aportes obligatorios a pensiones', 5013: 'Donaciones en dinero', 5014: 'Donaciones en activos', 5015: 'Impuestos solicitados como deducción', 5016: 'Los demás costos y deducciones',
    5019: 'Amortizaciones', 5028: 'Devoluciones de pagos de años anteriores', 5029: 'Anticipos por compras', 5030: 'Anticipos por honorarios', 5031: 'Anticipos por comisiones',
    5032: 'Anticipos por servicios', 5033: 'Anticipos por arrendamientos', 5034: 'Anticipos por intereses', 5035: 'Otros gastos pagados por anticipado', 5055: 'Viáticos',
    5056: 'Gastos de representación', 5058: 'Aportes, tasas y contribuciones', 5066: 'Impuesto nacional al consumo', 5088: 'Pérdida por diferencia en cambio', 5101: 'Gravamen a los movimientos financieros (4 x 1.000)'
  },
  1003: { 1302: 'Ventas', 1303: 'Servicios', 1304: 'Honorarios', 1305: 'Comisiones', 1306: 'Intereses y rendimientos financieros', 1307: 'Arrendamientos', 1308: 'Otros conceptos', 1309: 'Impuesto sobre las ventas', 1312: 'Tarjetas débito y crédito' },
  1007: { 4001: 'Ingresos de la actividad ordinaria', 4002: 'Otros ingresos', 4003: 'Intereses y rendimientos financieros', 4017: 'Recuperación de costos y deducciones', 4018: 'Ganancia por diferencia en cambio', 4019: 'Ingresos que son ganancia ocasional' },
  1008: { 1315: 'Clientes', 1316: 'Accionistas, socios y vinculados', 1317: 'Otras cuentas por cobrar', 1318: 'Deterioro de cartera' },
  1009: { 2201: 'Proveedores', 2202: 'Vinculados, accionistas y socios', 2203: 'Obligaciones financieras', 2204: 'Impuestos, gravámenes y tasas', 2206: 'Demás pasivos', 2207: 'Cálculo actuarial', 2208: 'Pasivos con documento de fecha cierta', 2214: 'Parafiscales, salud, pensión y cesantías', 2215: 'Pasivos laborales, sin cesantías' }
}

export const formatOf = (code) => Object.keys(CONCEPTS).find((format) => CONCEPTS[format][code]) ?? null

// Por el nombre: sirve igual con el PUC de Bi360, el del decreto 2650 o una
// cuenta creada por la empresa. Gana la primera que coincida.
const EXPENSES = [
  [/depreciaci|amortizaci|provisi|deterioro|castigo|impuesto de renta|p[eé]rdida en (venta|retiro)/i, 'NONE'],
  [/\beps\b|\barl?p?\b|salud|riesgos? (laboral|profesional)/i, '5011'],
  [/pensi[oó]n/i, '5012'],
  [/\bsena\b|\bicbf\b|parafiscal|cajas? de compensaci/i, '5010'],
  [/sueldo|salario|cesant[ií]a|prima de servicio|prima legal|vacacion|horas extra|mano de obra|n[oó]mina|incapacidad|auxilio|dotaci[oó]n|jornal|bonificaci/i, 'NONE'],
  [/multa|sanci[oó]n|no deducible/i, '5016N'],
  [/impuestos? asumido/i, '5015N'],
  [/movimientos financieros|4\s?x\s?1\.?000|\bgmf\b/i, '5101'],
  [/honorario|asesor[ií]a|revisor[ií]a/i, '5002'],
  [/comision/i, '5003'],
  [/arrend|alquiler/i, '5005'],
  [/inter[eé]s/i, '5006'],
  [/diferencia en cambio/i, '5088'],
  [/donaci/i, '5013'],
  [/vi[aá]tico/i, '5055'],
  [/representaci[oó]n/i, '5056'],
  [/contribuci|afiliaci|\btasas?\b/i, '5058'],
  [/impuesto|predial|industria y comercio/i, '5015'],
  [/servicio|mantenimiento|reparaci|transporte|flete|publicidad|propaganda|vigilancia|temporales/i, '5004']
]
const PARTNERS = /socio|accionista|vinculad|dividendo/i

/** Concepto que propone el programa para una cuenta de movimiento. */
export function defaultConcept({ code, name }) {
  const group = code.slice(0, 2)
  switch (code[0]) {
    case '1':
      if (group === '13') {
        if (/provisi|deterioro/i.test(name)) return '1318'
        if (PARTNERS.test(name)) return '1316'
        return code.startsWith('1305') ? '1315' : '1317'
      }
      if (group === '14') return '5007'
      if (group === '15' || group === '16') return /acumulad|provisi|deterioro/i.test(name) ? 'NONE' : '5008'
      return group === '17' ? '5035' : 'NONE'
    case '2':
      if (PARTNERS.test(name)) return '2202'
      if (group === '21') return '2203'
      if (group === '22') return '2201'
      if (group === '24' || /retenci[oó]n en la fuente|impuesto|industria y comercio|reteiva|reteica/i.test(name)) return '2204'
      if (/n[oó]mina(?! por)|parafiscal|\beps\b|\barl\b|\bicbf\b|\bsena\b|pensi[oó]n|(?<!intereses sobre )cesant[ií]a/i.test(name)) return '2214'
      if (group === '25') return '2215'
      return group === '26' ? 'NONE' : '2206'
    case '4':
      if (group === '41') return '4001'
      if (/financier|inter[eé]s|rendimiento/i.test(name)) return '4003'
      if (/diferencia en cambio/i.test(name)) return '4018'
      return /recuperaci|reintegro/i.test(name) ? '4017' : '4002'
    case '5':
      return EXPENSES.find(([pattern]) => pattern.test(name))?.[1] ?? '5016'
    case '6':
      return group === '62' ? '5007' : 'NONE'
    case '7':
      return EXPENSES.find(([pattern]) => pattern.test(name))?.[1] ?? (group === '71' ? '5007' : '5016')
    default:
      return 'NONE'
  }
}

// En qué formatos puede ir una cuenta, según su clase.
const ALLOWED = { 13: ['1008'], 14: ['1001'], 15: ['1001'], 16: ['1001'], 17: ['1001'], 2: ['1009'], 4: ['1007'], 5: ['1001'], 6: ['1001'], 7: ['1001'] }
export const allowedFormats = (code) => ALLOWED[code.slice(0, 2)] ?? ALLOWED[code[0]] ?? []

/** Lo que se elige para una cuenta. `null` vuelve a lo que propone el programa. */
export function parseConcept(account, value) {
  if (value === null || value === '' || value === undefined) return null
  const text = String(value).toUpperCase()
  if (text === 'NONE') return text
  const [, code, non] = /^(\d{4})(N?)$/.exec(text) ?? []
  const format = code && formatOf(code)
  if (!format || !allowedFormats(account.code).includes(format)) throw new Error('Ese concepto no corresponde a esta cuenta')
  if (non && format !== '1001') throw new Error('Solo los pagos pueden marcarse como no deducibles')
  return text
}

export const conceptOf = (account) => account.exogenaConcept || defaultConcept(account)

// Cuentas que se reconocen por lo que son, no por un concepto elegido.
export const isIva = ({ code, name }) => /^2408/.test(code) && !/retenci|retenid|industria/i.test(name)
export const isConsumption = ({ code, name }) => code[0] === '2' && /impuesto (nacional )?al consumo/i.test(name)
export const isWithheldIncome = ({ code, name }) => code[0] === '2' && !/iva|ventas|industria|\bica\b|n[oó]mina/i.test(name) && (/^2365/.test(code) || /retenci[oó]n en la fuente/i.test(name))
export const isWithheldIva = ({ code, name }) => code[0] === '2' && (/^2367/.test(code) || /reteiva|(iva|ventas) retenid/i.test(name))
export const isMunicipal = ({ name }) => /industria y comercio|\bica\b|reteica|predial/i.test(name)
export const isAdvanceIncome = ({ code, name }) => /^1355/.test(code) && /retenci[oó]n en la fuente/i.test(name)
export const isAdvanceIva = ({ code, name }) => /^1355/.test(code) && /reteiva|ventas retenid|iva retenid/i.test(name)
export const isTax = ({ code }) => /^(1355|24|2365|2367|2368)/.test(code)
