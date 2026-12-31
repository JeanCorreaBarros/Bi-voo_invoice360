import cron from 'node-cron'
import { platformDb, getTenantClient } from '../lib/db.js'
import { getCompanyModules } from '../lib/subscription.js'
import { sendPendingTickets } from '../modules/dian/dian.service.js'
import { sendDueReminders } from '../modules/reminders/reminder.service.js'
import { runDueRecurringTemplates, runDueScheduledInvoices } from '../modules/invoices/invoiceScheduler.service.js'

// Corre cada 15 minutos: por cada empresa activa, revisa si tiene
// plantillas recurrentes o facturas programadas vencidas y las genera. Un
// fallo en una empresa (o en una plantilla puntual) no debe afectar a las
// demás — se captura y se loguea por separado en cada nivel.
export function startInvoiceSchedulerJob() {
  cron.schedule('*/15 * * * *', async () => {
    let companies
    try {
      companies = await platformDb.company.findMany({ where: { active: true } })
    } catch (error) {
      console.error('[invoice-scheduler] no se pudo listar empresas activas:', error.message)
      return
    }

    for (const company of companies) {
      try {
        // Una empresa suspendida o sin Facturación no factura sola.
        const modules = await getCompanyModules(company.id)
        if (!modules.includes('invoicing') && !modules.includes('pos') && !modules.includes('receivables')) continue
        const tenantDb = await getTenantClient(company.id)
        if (modules.includes('receivables')) await remind(company, tenantDb)
        if (modules.includes('pos')) {
          const sent = await sendPendingTickets(tenantDb)
          if (sent > 0) console.log(`[invoice-scheduler] ${company.businessName}: ${sent} documento(s) POS enviados a la DIAN`)
        }
        if (!modules.includes('invoicing')) continue
        const [recurring, scheduled] = await Promise.all([
          runDueRecurringTemplates(tenantDb),
          runDueScheduledInvoices(tenantDb)
        ])
        const generated = recurring.filter((r) => r.ok).length + scheduled.filter((r) => r.ok).length
        if (generated > 0) {
          console.log(`[invoice-scheduler] ${company.businessName}: ${generated} factura(s) generada(s) automáticamente`)
        }
      } catch (error) {
        console.error(`[invoice-scheduler] error en empresa ${company.businessName}:`, error.message)
      }
    }
  })

  console.log('[invoice-scheduler] job programado cada 15 minutos')
}

// Un correo caído no puede detener las facturas de la empresa.
async function remind(company, db) {
  try {
    const sent = await sendDueReminders(db)
    if (sent > 0) console.log(`[invoice-scheduler] ${company.businessName}: ${sent} recordatorio(s) de cobro enviados`)
  } catch (error) {
    console.error(`[invoice-scheduler] recordatorios de ${company.businessName}:`, error.message)
  }
}
