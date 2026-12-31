"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { CARD, ErrorBox, ExpenseTaxSelect, MoneyFields, PRIMARY, moneyBody, newMoney } from "@/components/purchase-parts"
import { PurchaseWithholdings } from "@/components/purchase-withholdings"
import { SearchPicker } from "@/components/search-picker"
import { Button } from "@/components/ui/button"
import { VendorDialog } from "@/components/vendor-dialog"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { NO_SETTINGS, expenseSettings, heldBody, heldPercents, suggestWithholdings, type HeldForm, type WithholdingSettings } from "@/lib/purchase-withholdings"
import { CATEGORIES, EVERY, errorMessage, expenseTax, writtenHeld, type Bank, type Category, type Expense, type ExpenseItem, type ReceivedDraft, type Recurring } from "@/lib/purchases"
import { pesos } from "@/lib/sales-documents"
import type { Vendor } from "@/lib/support-documents"
import { readTax, sumLines, taxRows } from "@/lib/tax"

type Options = { suppliers: Vendor[]; accounts: { id: string; code: string; name: string }[]; costCenters: { id: string; code: string; name: string }[]; expenseAccountId: string | null; banks: Bank[] }
type Line = { key: number; description: string; amount: string; tax: string; accountId: string; costCenterId: string }

let nextKey = 0
const emptyLine = (): Line => ({ key: ++nextKey, description: "", amount: "", tax: "NONE", accountId: "", costCenterId: "" })
const lineFrom = (i: Partial<ExpenseItem> & { description: string; amount: number }): Line => ({ key: ++nextKey, description: i.description, amount: String(i.amount), tax: expenseTax(i), accountId: i.accountId ?? "", costCenterId: i.costCenterId ?? "" })
const heldFrom = (h: { retefuente?: number; reteica?: number; reteiva?: number }): HeldForm => ({ retefuente: String(h.retefuente ?? 0), reteica: String(h.reteica ?? 0), reteiva: String(h.reteiva ?? 0) })
const plusDays = (day: string, days: number) => new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10)

/**
 * Factura de un gasto o servicio. `expense`: editarla; `repeat`: registrar la de este periodo;
 * `received`: llenarla con la factura electrónica; `template`: el gasto que se repite, sin factura.
 */
export function ExpenseForm({ expense, repeat, received, template, onSaved, onCancel }: {
  expense?: Expense; repeat?: Recurring; received?: ReceivedDraft; template?: Recurring | "new"; onSaved: () => void; onCancel: () => void
}) {
  const can = useCan()
  const saved = template && template !== "new" ? template : repeat
  const [options, setOptions] = useState<Options | null>(null)
  const [settings, setSettings] = useState<WithholdingSettings>(NO_SETTINGS)
  const [form, setForm] = useState(() => {
    const date = expense?.day ?? received?.day ?? (repeat && repeat.nextDay <= today() ? repeat.nextDay : today())
    return {
      supplierId: received?.supplierId ?? saved?.supplier.id ?? "", invoiceNumber: expense?.invoiceNumber ?? received?.invoiceNumber ?? "",
      category: (expense?.category ?? saved?.data.category ?? "") as Category | "", date, note: expense?.note ?? saved?.data.note ?? "",
      dueDate: expense?.dueDay ?? received?.dueDay ?? (repeat?.data.creditDays ? plusDays(date, repeat.data.creditDays) : ""),
    }
  })
  const [plan, setPlan] = useState({ name: saved?.name ?? "", everyMonths: String(saved?.everyMonths ?? 1), nextDay: saved?.nextDay ?? today(), endDay: saved?.endDay ?? "", creditDays: String(saved?.data.creditDays ?? 0) })
  const [lines, setLines] = useState<Line[]>(() => {
    const items = expense?.details.map((d) => ({ ...d, amount: d.total })) ?? received?.lines.map((l) => ({ ...l, amount: l.total })) ?? saved?.data.items
    return items?.length ? items.map(lineFrom) : [emptyLine()]
  })
  const [held, setHeld] = useState<HeldForm>(expense ? heldFrom(expense) : saved ? heldFrom(saved.data) : received ? writtenHeld(received.held) : {})
  const [paid, setPaid] = useState(false)
  const [money, setMoney] = useState(newMoney)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const alertRef = useRef<HTMLDivElement>(null)

  const loadOptions = () => apiJson("expenses/options").then((r) => setOptions(r.data))
  useEffect(() => {
    loadOptions().catch((e) => setError(e.message))
    apiJson("withholdings/settings").then((r) => setSettings(r.data)).catch(() => {})
  }, [])
  // Un gasto guardado trae el proveedor escrito: se busca por su documento.
  useEffect(() => {
    if (!expense || !options) return
    const found = options.suppliers.find((s) => s.nit === expense.supplierNit) ?? options.suppliers.find((s) => s.name === expense.supplierName)
    if (found) setForm((f) => (f.supplierId ? f : { ...f, supplierId: found.id }))
  }, [expense, options])
  useEffect(() => { if (error) alertRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }) }, [error])

  const set = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); setError("") }
  const setLine = (key: number, patch: Partial<Line>) => { setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))); setError("") }
  const suppliers = useMemo(() => (options?.suppliers ?? []).map((s) => ({ id: s.id, label: s.name, detail: s.nit ?? undefined })), [options])
  const accounts = useMemo(() => (options?.accounts ?? []).map((a) => ({ id: a.id, label: `${a.code} ${a.name}` })), [options])
  const supplier = options?.suppliers.find((s) => s.id === form.supplierId) ?? null

  const totals = sumLines(lines.map((l) => ({ net: Math.round((Number(l.amount) || 0) * 100) / 100, ...(l.tax === "NONE" ? { taxKind: "NONE" as const } : readTax(l.tax)) })))
  const rates = expenseSettings(settings, form.category)
  const percents = heldPercents(held, suggestWithholdings(rates, supplier, totals.subtotal, totals.iva).percents)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.supplierId) return setError("Elige el proveedor")
    if (!form.category) return setError("Elige qué clase de gasto es")
    setBusy(true); setError("")
    const body = {
      ...form, ...heldBody(percents),
      items: lines.filter((l) => l.description.trim() || l.amount).map((l) => ({
        description: l.description, amount: Number(l.amount), ...(l.tax === "NONE" ? { taxKind: "NONE", taxPercent: 0 } : readTax(l.tax)), accountId: l.accountId || null, costCenterId: l.costCenterId || null,
      })),
    }
    try {
      if (template) {
        await apiJson(`expenses/recurring${saved ? `/${saved.id}` : ""}`, { method: saved ? "PUT" : "POST", body: JSON.stringify({ ...body, ...plan, everyMonths: Number(plan.everyMonths), creditDays: Number(plan.creditDays) }) })
      } else {
        await apiJson(expense ? `expenses/${expense.id}` : "expenses", {
          method: expense ? "PUT" : "POST",
          body: JSON.stringify({ ...body, ...(!expense && { payment: paid ? moneyBody(money) : null, recurringExpenseId: repeat?.id, receivedInvoiceId: received?.id }) }),
        })
      }
      toast.success(template ? "Guardado. Te lo recordamos cuando llegue la fecha" : "Gasto guardado")
      onSaved()
    } catch (err) { setError(errorMessage(err, "No se pudo guardar")) }
    finally { setBusy(false) }
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <div>
        <button type="button" onClick={onCancel} className="flex items-center gap-1.5 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline"><ArrowLeft className="h-4 w-4" /> Volver</button>
        <h1 className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{template ? (saved ? `Editar ${saved.name}` : "Nuevo gasto que se repite") : expense ? `Editar gasto ${expense.invoiceNumber}` : "Registrar gasto"}</h1>
        <p className="text-sm text-gray-600">{template ? "Bi360 te avisa cuando llegue la fecha. Tú revisas el valor y lo registras: nunca se registra solo." : repeat ? `${repeat.name}, del ${formatDay(repeat.nextDay)}. Revisa el valor y escribe el número de la factura.` : "Arriendo, honorarios, luz, internet y todo lo que no entra al inventario."}</p>
      </div>
      {received?.supplierIsNew && <p className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">Agregamos a {received.supplierName} en Proveedores con los datos de su factura.</p>}

      <section className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label htmlFor="ex-supplier" className={LABEL}>Proveedor</label>
            <SearchPicker id="ex-supplier" value={form.supplierId} options={suppliers} onSelect={(supplierId) => set({ supplierId })} placeholder="Busca por nombre o documento" />
          </div>
          {can("supplier.manage") && !received && <Button type="button" variant="outline" className="h-11" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Nuevo proveedor</Button>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SelectField label="Clase de gasto" value={form.category} options={CATEGORIES} onChange={(category) => set({ category: category as Category })} hint="Con ella se sugieren las retenciones." />
          {template ? (
            <div>
              <label htmlFor="ex-name" className={LABEL}>Nombre para reconocerlo</label>
              <input id="ex-name" maxLength={120} value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} placeholder="Ej: Arriendo del local" className={FIELD} />
            </div>
          ) : (
            <div>
              <label htmlFor="ex-number" className={LABEL}>Número de la factura</label>
              <input id="ex-number" maxLength={40} readOnly={Boolean(received)} value={form.invoiceNumber} onChange={(e) => set({ invoiceNumber: e.target.value })} className={FIELD} />
            </div>
          )}
        </div>
        {template ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SelectField label="Se repite" value={plan.everyMonths} options={EVERY} onChange={(everyMonths) => everyMonths && setPlan({ ...plan, everyMonths })} />
            <div>
              <label htmlFor="ex-next" className={LABEL}>Próxima fecha</label>
              <input id="ex-next" type="date" value={plan.nextDay} onChange={(e) => setPlan({ ...plan, nextDay: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="ex-credit" className={LABEL}>Días para pagarla</label>
              <input id="ex-credit" type="number" inputMode="numeric" min="0" max="365" value={plan.creditDays} onChange={(e) => setPlan({ ...plan, creditDays: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="ex-end" className={LABEL}>Hasta (opcional)</label>
              <input id="ex-end" type="date" min={plan.nextDay} value={plan.endDay} onChange={(e) => setPlan({ ...plan, endDay: e.target.value })} className={FIELD} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ex-date" className={LABEL}>Fecha de la factura</label>
              <input id="ex-date" type="date" max={today()} readOnly={Boolean(received)} value={form.date} onChange={(e) => set({ date: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="ex-due" className={LABEL}>Se vence el (opcional)</label>
              <input id="ex-due" type="date" min={form.date} value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={FIELD} />
            </div>
          </div>
        )}
      </section>

      <section className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <h2 className="font-bold text-gray-900">Qué pagaste</h2>
        {lines.map((l, i) => (
          <div key={l.key} role="group" aria-label={`Renglón ${i + 1}`} className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_170px_170px_40px] gap-3 items-end border-b border-gray-100 pb-4 last:border-0 last:pb-0">
            <div className="col-span-2 lg:col-span-1">
              <label htmlFor={`exd-${l.key}`} className={LABEL}>Descripción</label>
              <input id={`exd-${l.key}`} value={l.description} maxLength={500} onChange={(e) => setLine(l.key, { description: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`exa-${l.key}`} className={LABEL}>Valor sin impuesto</label>
              <input id={`exa-${l.key}`} type="number" inputMode="decimal" min="0" step="any" value={l.amount} onChange={(e) => setLine(l.key, { amount: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`ext-${l.key}`} className={LABEL}>Impuesto</label>
              <ExpenseTaxSelect id={`ext-${l.key}`} value={l.tax} onChange={(tax) => setLine(l.key, { tax })} />
            </div>
            <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} aria-label={`Quitar renglón ${i + 1}`} className="col-span-2 lg:col-span-1 lg:row-start-1 lg:col-start-4 text-red-600 justify-self-end"><Trash2 className="h-4 w-4" /></Button>
            {accounts.length > 0 && (
              <div className={`col-span-2 lg:col-span-4 grid grid-cols-1 gap-3 ${options!.costCenters.length ? "sm:grid-cols-2" : ""}`}>
                <div>
                  <label htmlFor={`exc-${l.key}`} className={LABEL}>Cuenta del gasto</label>
                  <SearchPicker id={`exc-${l.key}`} value={l.accountId || options!.expenseAccountId || ""} options={accounts} onSelect={(accountId) => setLine(l.key, { accountId })} placeholder="Busca por código o nombre" />
                </div>
                {options!.costCenters.length > 0 && <SelectField label="Centro de costo" value={l.costCenterId} options={options!.costCenters.map((c) => [c.id, `${c.code} ${c.name}`])} empty="Sin centro de costo" onChange={(costCenterId) => setLine(l.key, { costCenterId })} />}
              </div>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" onClick={() => setLines([...lines, emptyLine()])}><Plus className="h-4 w-4" /> Agregar renglón</Button>
      </section>

      <section className="space-y-2">
        <h2 className="font-bold text-gray-900">Retenciones que le haces</h2>
        <PurchaseWithholdings value={held} onChange={setHeld} settings={rates} supplier={supplier} subtotal={totals.subtotal} iva={totals.iva} total={totals.total} />
      </section>

      <section className={`${CARD} p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-6`}>
        <div className="space-y-4">
          {!expense && !template && can("accounting.entry.manage") && (
            <>
              <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-800">
                <legend className={LABEL}>¿Ya la pagaste?</legend>
                {([[false, "Todavía no"], [true, "Sí, completa"]] as const).map(([value, label]) => (
                  <label key={label} className="flex items-center gap-2"><input type="radio" name="ex-paid" className="h-4 w-4" checked={paid === value} onChange={() => setPaid(value)} /> {label}</label>
                ))}
              </fieldset>
              {paid ? <MoneyFields id="ex-pay" value={money} onChange={setMoney} banks={options?.banks ?? []} withDate={false} /> : <p className="text-sm text-gray-600">Queda en Cuentas por pagar.</p>}
            </>
          )}
          <div>
            <label htmlFor="ex-note" className={LABEL}>Nota (opcional)</label>
            <textarea id="ex-note" rows={2} maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={`${FIELD} h-auto py-2`} />
          </div>
        </div>
        <dl className="space-y-2 text-sm text-gray-700">
          {([["Subtotal", totals.subtotal], ...(totals.tax > 0 ? taxRows(totals) : [])] as [string, number][]).map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="tabular-nums">{pesos(value)}</dd></div>)}
          <div className="flex justify-between gap-4 text-lg font-bold text-gray-900 border-t border-gray-200 pt-2"><dt>Total</dt><dd className="tabular-nums">{pesos(totals.total)}</dd></div>
          {received && Math.abs(received.total - totals.total) >= 0.01 && <p className="text-amber-800">La factura que subiste dice {pesos(received.total)}. Revisa si trae un descuento general, una propina u otro impuesto.</p>}
        </dl>
      </section>

      <div ref={alertRef}><ErrorBox>{error}</ErrorBox></div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button type="submit" disabled={busy || !options} className={PRIMARY}>{busy ? "Guardando..." : template ? "Guardar" : expense ? "Guardar cambios" : "Registrar gasto"}</Button>
      </div>

      <VendorDialog open={adding} supplier onClose={() => setAdding(false)} onSaved={async (v) => { await loadOptions().catch(() => {}); set({ supplierId: v.id }); setAdding(false) }} />
    </form>
  )
}
