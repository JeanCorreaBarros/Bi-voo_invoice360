import crypto from 'node:crypto'
import { signDocument } from './sign.js'
import { el } from './xml.js'

// Documento soporte de pago de nómina electrónica y su nota de ajuste, según el
// anexo técnico 1.0 (Resolución DIAN 000013 de 2021, hoy en la 000227 de 2025).

const VERSION = {
  PAYROLL: 'V1.0: Documento Soporte de Pago de Nómina Electrónica',
  NOTE: 'V1.0: Nota de Ajuste de Documento Soporte de Pago de Nómina Electrónica'
}
const NOTE_TYPE = { PAYROLL_REPLACE: '1', PAYROLL_DELETE: '2' }
const CATALOG = { TEST: 'https://catalogo-vpfe-hab.dian.gov.co', PRODUCTION: 'https://catalogo-vpfe.dian.gov.co' }
const sha384 = (value) => crypto.createHash('sha384').update(value).digest('hex')

/** Dos decimales, sin redondear. */
export const cents = (value) => { const v = Math.floor(Math.abs(Number(value ?? 0)) * 100 + 1e-6) / 100; return v.toFixed(2) }

/** Código único del documento (numeral 8.1.1.1 del anexo). */
export const cuneOf = ({ number, date, time, earned, deducted, net, nit, document, type, pin, environment }) =>
  sha384(`${number}${date}${time}${cents(earned)}${cents(deducted)}${cents(net)}${nit}${document}${type}${pin}${environment}`)

const node = (name, attributes = {}, children = []) => el(name, attributes, children)
/** Un grupo solo va si tiene algo adentro. */
const group = (name, items) => { const list = items.filter(Boolean); return list.length ? el(name, list) : null }
const value = (name, amount) => (Number(amount) > 0 ? el(name, cents(amount)) : null)
const place = (code) => ({ Pais: 'CO', DepartamentoEstado: code.slice(0, 2), MunicipioCiudad: code })

const HOURS = [['HEDs', 'HED'], ['HENs', 'HEN'], ['HRNs', 'HRN'], ['HEDDFs', 'HEDDF'], ['HRDDFs', 'HRDDF'], ['HENDFs', 'HENDF'], ['HRNDFs', 'HRNDF']]

function earnings(e) {
  const absence = (name, list, paid = true) => list.map((a) => node(name, {
    FechaInicio: a.from, FechaFin: a.to, Cantidad: a.days, ...(a.type ? { Tipo: a.type } : {}), ...(paid ? { Pago: cents(a.amount) } : {})
  }))
  return el('Devengados', [
    node('Basico', { DiasTrabajados: e.days, SueldoTrabajado: cents(e.wages) }),
    e.transport > 0 && node('Transporte', { AuxilioTransporte: cents(e.transport) }),
    ...HOURS.map(([list, name]) => group(list, e.hours.filter((h) => h.code === name).map((h) => node(name, { Cantidad: h.quantity.toFixed(2), Porcentaje: h.percent.toFixed(2), Pago: cents(h.amount) })))),
    group('Vacaciones', [...absence('VacacionesComunes', e.vacations), ...e.vacationCash.map((v) => node('VacacionesCompensadas', { Cantidad: v.days, Pago: cents(v.amount) }))]),
    e.bonus && node('Primas', { Cantidad: e.bonus.days, Pago: cents(e.bonus.amount) }),
    e.severance && node('Cesantias', { Pago: cents(e.severance.amount), Porcentaje: '12.00', PagoIntereses: cents(e.severance.interest) }),
    group('Incapacidades', absence('Incapacidad', e.sick)),
    group('Licencias', [...absence('LicenciaMP', e.parental), ...absence('LicenciaR', e.paidLeave), ...absence('LicenciaNR', e.unpaidLeave, false)]),
    group('Bonificaciones', [...e.bonuses.map((v) => node('Bonificacion', { BonificacionS: cents(v) })), ...e.bonusesOut.map((v) => node('Bonificacion', { BonificacionNS: cents(v) }))]),
    group('OtrosConceptos', e.others.map((o) => node('OtroConcepto', { DescripcionConcepto: o.name, ConceptoNS: cents(o.amount) }))),
    group('Comisiones', e.commissions.map((v) => value('Comision', v))),
    value('Indemnizacion', e.indemnity), value('Reintegro', e.refund)
  ])
}

const deductions = (d) => el('Deducciones', [
  node('Salud', { Porcentaje: d.health.percent.toFixed(2), Deduccion: cents(d.health.amount) }),
  node('FondoPension', { Porcentaje: d.pension.percent.toFixed(2), Deduccion: cents(d.pension.amount) }),
  d.solidarity && node('FondoSP', { Porcentaje: d.solidarity.percent.toFixed(2), DeduccionSP: cents(d.solidarity.amount), PorcentajeSub: d.solidarity.otherPercent.toFixed(2), DeduccionSub: cents(d.solidarity.other) }),
  group('Libranzas', d.loansOut.map((l) => node('Libranza', { Descripcion: l.name, Deduccion: cents(l.amount) }))),
  group('PagosTerceros', d.thirdParties.map((v) => value('PagoTercero', v))),
  group('OtrasDeducciones', d.others.map((v) => value('OtraDeduccion', v))),
  value('PensionVoluntaria', d.voluntary), value('RetencionFuente', d.withholding), value('AFC', d.afc), value('Deuda', d.debt)
])

/**
 * `source`: { kind, number, prefix, consecutive, date, time, environment, employer, worker, period, payment, payDays, earnings, deductions, totals, predecessor }.
 * Devuelve el XML firmado y su CUNE.
 */
export function buildPayroll(source, { supplier, software, signer }) {
  const { kind, number, date, time } = source
  const note = NOTE_TYPE[kind]
  const deletes = kind === 'PAYROLL_DELETE'
  const environment = source.environment === 'PRODUCTION' ? '1' : '2'
  const type = note ? '103' : '102'
  const totals = deletes ? { earned: 0, deducted: 0, net: 0 } : source.totals
  const cune = cuneOf({ number, date, time, ...totals, nit: supplier.id, document: deletes ? '0' : source.worker.document, type, pin: software.pin, environment })
  const company = { RazonSocial: supplier.name, NIT: supplier.id, DV: supplier.dv }

  const content = [
    note && node(deletes ? 'EliminandoPredecesor' : 'ReemplazandoPredecesor', { NumeroPred: source.predecessor.number, CUNEPred: source.predecessor.cune, FechaGenPred: source.predecessor.date }),
    !deletes && node('Periodo', {
      FechaIngreso: source.period.hired, ...(source.period.left ? { FechaRetiro: source.period.left } : {}), FechaLiquidacionInicio: source.period.from, FechaLiquidacionFin: source.period.to,
      TiempoLaborado: String(source.period.time), FechaGen: date
    }),
    node('NumeroSecuenciaXML', { ...(deletes ? {} : { CodigoTrabajador: source.worker.code }), Prefijo: source.prefix, Consecutivo: source.consecutive, Numero: number }),
    node('LugarGeneracionXML', { ...place(supplier.municipalityCode), Idioma: 'es' }),
    node('ProveedorXML', { ...company, SoftwareID: software.id, SoftwareSC: sha384(`${software.id}${software.pin}${number}`) }),
    el('CodigoQR', `${CATALOG[source.environment]}/document/searchqr?documentkey=${cune}`),
    node('InformacionGeneral', {
      Version: note ? VERSION.NOTE : VERSION.PAYROLL, Ambiente: environment, TipoXML: type, CUNE: cune, EncripCUNE: 'CUNE-SHA384', FechaGen: date, HoraGen: time,
      ...(deletes ? {} : { PeriodoNomina: source.frequency, TipoMoneda: 'COP' })
    }),
    source.note ? el('Notas', source.note) : null,
    node('Empleador', { ...company, ...place(supplier.municipalityCode), Direccion: supplier.address }),
    ...(deletes ? [] : [
      node('Trabajador', {
        TipoTrabajador: source.worker.type, SubTipoTrabajador: source.worker.subtype, AltoRiesgoPension: 'false', TipoDocumento: source.worker.documentType, NumeroDocumento: source.worker.document,
        PrimerApellido: source.worker.lastName, SegundoApellido: source.worker.secondLastName ?? '', PrimerNombre: source.worker.firstName, ...(source.worker.otherNames ? { OtrosNombres: source.worker.otherNames } : {}),
        LugarTrabajoPais: 'CO', LugarTrabajoDepartamentoEstado: source.worker.municipality.slice(0, 2), LugarTrabajoMunicipioCiudad: source.worker.municipality, LugarTrabajoDireccion: supplier.address,
        SalarioIntegral: String(source.worker.integral), TipoContrato: source.worker.contract, Sueldo: cents(source.worker.salary), CodigoTrabajador: source.worker.code
      }),
      node('Pago', {
        Forma: '1', Metodo: source.payment.method, ...(source.payment.bank ? { Banco: source.payment.bank, TipoCuenta: source.payment.accountType, NumeroCuenta: source.payment.account } : {})
      }),
      el('FechasPagos', source.payDays.map((day) => el('FechaPago', day))),
      earnings(source.earnings), deductions(source.deductions),
      el('DevengadosTotal', cents(totals.earned)), el('DeduccionesTotal', cents(totals.deducted)), el('ComprobanteTotal', cents(totals.net))
    ])
  ]
  const root = note ? 'NominaIndividualDeAjuste' : 'NominaIndividual'
  const namespace = `dian:gov:co:facturaelectronica:${root}`
  const xml = signDocument({
    root, signer, signingTime: `${date}T${time}`, body: note ? [el('TipoNota', note), el(deletes ? 'Eliminar' : 'Reemplazar', content)] : content,
    dialect: { namespace, location: `${namespace} ${root}ElectronicaXSD.xsd`, attributes: ' SchemaLocation=""' }
  })
  return { xml, uuid: cune, total: totals.net }
}
