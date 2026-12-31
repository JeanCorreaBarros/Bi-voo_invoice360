// Nóminas inventadas para el set de pruebas de la DIAN: no son de nadie.

const EMPTY = { hours: [], vacations: [], vacationCash: [], sick: [], parental: [], paidLeave: [], unpaidLeave: [], bonuses: [], bonusesOut: [], others: [], commissions: [], indemnity: 0, refund: 0, transport: 0 }

export function payrollTestSource({ kind, supplier, now, reference, sequence }) {
  const wages = 2000000 + (sequence % 40) * 50000
  const held = Math.round(wages * 0.04)
  const from = `${now.date.slice(0, 7)}-01`
  const prefix = kind === 'PAYROLL' ? 'PNE' : 'PNA'
  return {
    kind, ...now, prefix, consecutive: sequence, number: `${prefix}${sequence}`, frequency: '5', note: 'Documento del set de pruebas',
    predecessor: reference && { number: reference.number, cune: reference.uuid, date: reference.date },
    period: { hired: from, from, to: now.date, time: Number(now.date.slice(8)) },
    worker: {
      type: '01', subtype: '00', documentType: '13', document: String(1000000000 + sequence), lastName: 'PRUEBA', secondLastName: 'PRUEBA', firstName: 'EMPLEADO', code: String(sequence),
      municipality: supplier.municipalityCode, integral: false, contract: '2', salary: wages
    },
    payment: { method: '10' }, payDays: [now.date],
    earnings: { ...EMPTY, days: 30, wages },
    deductions: { health: { percent: 4, amount: held }, pension: { percent: 4, amount: held }, loansOut: [], thirdParties: [], others: [] },
    totals: { earned: wages, deducted: held * 2, net: wages - held * 2 }
  }
}
