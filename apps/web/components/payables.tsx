"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { ChevronDown, Search } from "lucide-react"
import { FIELD, LABEL } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, Modal, ModalButtons, MoneyFields, PageTitle, Tabs, moneyBody, newMoney, useDelayed } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { PAYABLE_KIND, errorMessage, methodLabel, type Bank, type Payable, type Payment } from "@/lib/purchases"
import { pesos } from "@/lib/sales-documents"

type Status = "open" | "favor" | "all"
type Result = { documents: Payable[]; banks: Bank[]; totals: { owed: number; late: number; soon: number; favor: number } }
const PAGE = 60
const idOf = (d: Payable) => `${d.type}-${d.id}`
const round2 = (n: number) => Math.round(n * 100) / 100

/** Todo lo que se le debe a los proveedores y lo que ellos deben. */
export function Payables() {
  const can = useCan()
  const [status, setStatus] = useState<Status>("open")
  const [search, setSearch] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState("")
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [opened, setOpened] = useState("")
  const [paying, setPaying] = useState<Payable[] | null>(null)
  const [using, setUsing] = useState<Payable | null>(null)
  const [refunding, setRefunding] = useState<Payable | null>(null)
  const [shown, setShown] = useState(PAGE)
  const term = useDelayed(search)
  const turn = useRef(0)

  const load = useCallback(async () => {
    const mine = ++turn.current
    try {
      const { data } = await apiJson(`payables?status=${status}&search=${encodeURIComponent(term)}`)
      if (mine === turn.current) { setResult(data); setError(""); setChosen((c) => new Set([...c].filter((id) => data.documents.some((d: Payable) => idOf(d) === id && d.balance > 0)))) }
    } catch (err) { if (mine === turn.current) setError(errorMessage(err)) }
  }, [status, term])
  useEffect(() => { load(); setShown(PAGE) }, [load])

  const manage = can("accounting.entry.manage")
  const documents = result?.documents ?? []
  const picked = documents.filter((d) => chosen.has(idOf(d)))
  const toggle = (d: Payable) => setChosen((c) => { const next = new Set(c); if (!next.delete(idOf(d))) next.add(idOf(d)); return next })
  const voidPayment = async (p: Payment) => {
    if (!window.confirm("¿Anular este movimiento? Si cubrió varias facturas, se anula en todas, junto con su comprobante contable.")) return
    try { await apiJson(`payables/payments/${p.id}/void`, { method: "PATCH" }); toast.success("Anulado"); load() } catch (err) { toast.error(errorMessage(err), { duration: 7000 }) }
  }
  const done = () => { setPaying(null); setUsing(null); setRefunding(null); setChosen(new Set()); load() }

  return (
    <>
      <PageTitle title="Cuentas por pagar" about="Lo que les debes a tus proveedores por compras, gastos y documentos soporte" />
      {result && (
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {([["Debes en total", result.totals.owed, ""], ["Vencido", result.totals.late, "text-red-700"], ["Vence en 7 días", result.totals.soon, ""], ["A tu favor", result.totals.favor, "text-emerald-800"]] as const).map(([label, value, color]) => (
            <div key={label} className={`${CARD} p-4 min-w-0`}><dt className="text-sm text-gray-600">{label}</dt><dd className={`text-base sm:text-xl font-bold tabular-nums break-words ${value > 0 && color ? color : "text-gray-900"}`}>{pesos(value)}</dd></div>
          ))}
        </dl>
      )}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <Tabs label="Qué ver" value={status} onChange={(s) => { setStatus(s); setChosen(new Set()) }} options={[["open", "Por pagar"], ["favor", "A tu favor"], ["all", "Todas"]]} />
        <div className="relative flex-1 sm:max-w-sm sm:ml-auto">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-gray-400" aria-hidden />
          <input aria-label="Buscar proveedor o factura" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Proveedor, documento o factura" className={`${FIELD} pl-9`} />
        </div>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!result ? !error && <p className="py-12 text-center text-sm text-gray-600">Cargando...</p> : documents.length === 0 ? (
        <Empty>{term ? "Nada coincide con la búsqueda." : status === "favor" ? "Ningún proveedor te debe plata." : status === "open" ? "No le debes a nadie." : "Todavía no hay compras ni gastos."}</Empty>
      ) : (
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {documents.slice(0, shown).map((d) => (
            <li key={idOf(d)} className="p-4 sm:px-5">
              <div className="flex items-start gap-3">
                {manage && d.balance > 0 && <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[hsl(209,79%,27%)]" checked={chosen.has(idOf(d))} onChange={() => toggle(d)} aria-label={`Elegir ${d.code} de ${d.supplierName}`} />}
                <div className="min-w-0 flex-1 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 break-words">{d.supplierName}</p>
                    <p className="text-sm text-gray-600 break-words">{PAYABLE_KIND[d.kind]} {d.code} · {formatDay(d.day)}</p>
                    <p className="mt-1">{d.daysLate > 0 ? <Badge tone="red">Vencida hace {d.daysLate} {d.daysLate === 1 ? "día" : "días"}</Badge> : d.dueDay && d.balance > 0 ? <Badge tone="gray">Vence {formatDay(d.dueDay)}</Badge> : null}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className={`text-lg font-bold tabular-nums ${d.balance < 0 ? "text-emerald-800" : "text-gray-900"}`}>{d.balance < 0 ? `${pesos(-d.balance)} a favor` : pesos(d.balance)}</p>
                    <button type="button" aria-expanded={opened === idOf(d)} onClick={() => setOpened(opened === idOf(d) ? "" : idOf(d))} className="inline-flex items-center gap-1 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline">Detalle <ChevronDown className={`h-4 w-4 transition-transform ${opened === idOf(d) ? "rotate-180" : ""}`} aria-hidden /></button>
                  </div>
                </div>
              </div>
              {opened === idOf(d) && (
                <div className="mt-3 rounded-xl bg-gray-50 p-4 text-sm space-y-3">
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {([["Total", d.total], ["Retenido", d.withheld], ["Devuelto o rebajado", d.credited], ["Pagado", d.paid]] as const).map(([label, value]) => <div key={label}><dt className="text-xs text-gray-600">{label}</dt><dd className="font-semibold text-gray-900 tabular-nums">{pesos(value)}</dd></div>)}
                  </dl>
                  {d.payments.length > 0 && (
                    <ul className="divide-y divide-gray-200 border-t border-gray-200">
                      {d.payments.map((p) => (
                        <li key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                          <span className="min-w-0 break-words text-gray-700">{formatDay(p.day)} · {p.kind === "CREDIT" ? "Saldo a favor" : p.kind === "REFUND" ? `Devolución del dinero · ${methodLabel(p.method)}` : methodLabel(p.method)}{p.bankAccount && ` · ${p.bankAccount}`}{p.reference && ` · ${p.reference}`}{p.user && ` · ${p.user}`}</span>
                          <span className="flex items-center gap-3"><b className="tabular-nums text-gray-900">{pesos(p.amount)}</b>{manage && <button type="button" onClick={() => voidPayment(p)} className="text-xs font-semibold text-red-700 hover:underline">Anular</button>}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {manage && (
                <div className="mt-3 flex flex-wrap gap-2 sm:justify-end">
                  {d.balance > 0 && <Button size="sm" variant="outline" onClick={() => setPaying([d])}>Pagar</Button>}
                  {d.balance < 0 && <><Button size="sm" variant="outline" onClick={() => setUsing(d)}>Usar en otra factura</Button><Button size="sm" variant="outline" onClick={() => setRefunding(d)}>Me la devolvieron</Button></>}
                </div>
              )}
            </li>
          ))}
          {documents.length > shown && <li className="p-3 text-center"><Button variant="ghost" onClick={() => setShown(shown + PAGE)}>Ver más</Button></li>}
        </ul>
      )}
      {picked.length > 0 && (
        <div className="sticky bottom-20 lg:bottom-4 z-20 rounded-2xl bg-gray-900 text-white p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
          <span className="text-sm">{picked.length} {picked.length === 1 ? "factura" : "facturas"} · <b className="tabular-nums">{pesos(round2(picked.reduce((s, d) => s + d.balance, 0)))}</b></span>
          <span className="flex gap-2"><Button variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setChosen(new Set())}>Quitar</Button><Button className="bg-white text-gray-900 hover:bg-gray-100" onClick={() => setPaying(picked)}>Pagar juntas</Button></span>
        </div>
      )}
      {paying && <PayDialog documents={paying} banks={result?.banks ?? []} onClose={() => setPaying(null)} onDone={done} />}
      {using && <CreditDialog source={using} onClose={() => setUsing(null)} onDone={done} />}
      {refunding && <RefundDialog source={refunding} banks={result?.banks ?? []} onClose={() => setRefunding(null)} onDone={done} />}
    </>
  )
}

function useSave(onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const save = async (path: string, body: object, message: string) => {
    setBusy(true); setError("")
    try { await apiJson(path, { method: "POST", body: JSON.stringify(body) }); toast.success(message); onDone() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return { busy, error, save }
}
const itemsOf = (documents: Payable[], amounts: Record<string, string>) => documents.map((d) => ({ type: d.type, id: d.id, amount: Number(amounts[idOf(d)]) })).filter((i) => i.amount > 0)
const totalOf = (documents: Payable[], amounts: Record<string, string>) => round2(itemsOf(documents, amounts).reduce((s, i) => s + i.amount, 0))

function AmountList({ documents, amounts, onChange }: { documents: Payable[]; amounts: Record<string, string>; onChange: (a: Record<string, string>) => void }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 px-4">
      {documents.map((d) => (
        <li key={idOf(d)} className="py-3 grid grid-cols-[minmax(0,1fr)_140px] gap-3 items-end">
          <div className="min-w-0 text-sm"><p className="font-semibold text-gray-900 break-words">{d.supplierName}</p><p className="text-gray-600 break-words">{d.code} · debes {pesos(d.balance)}</p></div>
          <div>
            <label htmlFor={`pa-${idOf(d)}`} className={LABEL}>Pagas<span className="sr-only"> de {d.code}</span></label>
            <input id={`pa-${idOf(d)}`} type="number" inputMode="decimal" min="0" max={d.balance} step="any" value={amounts[idOf(d)] ?? ""} onChange={(e) => onChange({ ...amounts, [idOf(d)]: e.target.value })} className={FIELD} />
          </div>
        </li>
      ))}
    </ul>
  )
}
const Total = ({ label, value }: { label: string; value: number }) => <p className="flex justify-between gap-4 text-sm font-bold text-gray-900"><span>{label}</span><span className="tabular-nums">{pesos(value)}</span></p>

function PayDialog({ documents, banks, onClose, onDone }: { documents: Payable[]; banks: Bank[]; onClose: () => void; onDone: () => void }) {
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(documents.map((d) => [idOf(d), String(d.balance)])))
  const [money, setMoney] = useState(newMoney)
  const { busy, error, save } = useSave(onDone)
  const total = totalOf(documents, amounts)
  return (
    <Modal open wide busy={busy} onClose={onClose} title={documents.length === 1 ? "Registrar pago" : `Pagar ${documents.length} facturas`} about="Bi360 no mueve la plata: deja registrado lo que ya pagaste."
      footer={<><Total label="Total del pago" value={total} /><ErrorBox>{error}</ErrorBox><ModalButtons onClose={onClose} busy={busy} form="pay-form" label="Registrar pago" disabled={!total} /></>}>
      <form id="pay-form" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); save("payables/pay", { ...moneyBody(money), items: itemsOf(documents, amounts) }, "Pago registrado") }}>
        <AmountList documents={documents} amounts={amounts} onChange={setAmounts} />
        <MoneyFields id="pay" value={money} onChange={setMoney} banks={banks} />
      </form>
    </Modal>
  )
}

function CreditDialog({ source, onClose, onDone }: { source: Payable; onClose: () => void; onDone: () => void }) {
  const [documents, setDocuments] = useState<Payable[] | null>(null)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState("")
  const { busy, error, save } = useSave(onDone)
  const available = -source.balance
  useEffect(() => {
    apiJson("payables?status=open").then(({ data }) => {
      const same: Payable[] = data.documents.filter((d: Payable) => d.key === source.key)
      let left = available
      setDocuments(same)
      setAmounts(Object.fromEntries(same.map((d) => { const n = round2(Math.min(left, d.balance)); left = round2(left - n); return [idOf(d), n ? String(n) : ""] })))
    }).catch((err) => setFailed(errorMessage(err)))
  }, [source.key, available])
  const total = totalOf(documents ?? [], amounts)
  return (
    <Modal open wide busy={busy} onClose={onClose} title="Usar el saldo a favor" about={`${source.supplierName} te debe ${pesos(available)} de la factura ${source.code}. No se mueve plata.`}
      footer={documents?.length ? <><Total label="Se usa" value={total} /><ErrorBox>{error}</ErrorBox><ModalButtons onClose={onClose} busy={busy} form="credit-form" label="Usar saldo" disabled={!total} /></> : undefined}>
      <ErrorBox>{failed}</ErrorBox>
      {documents?.length === 0 && <p className="text-sm text-gray-700">No le debes otras facturas a este proveedor. El saldo queda disponible para la próxima.</p>}
      {documents && documents.length > 0 && <form id="credit-form" noValidate onSubmit={(e) => { e.preventDefault(); save("payables/credit", { from: { type: source.type, id: source.id }, items: itemsOf(documents, amounts) }, "Saldo a favor usado") }}><AmountList documents={documents} amounts={amounts} onChange={setAmounts} /></form>}
    </Modal>
  )
}

function RefundDialog({ source, banks, onClose, onDone }: { source: Payable; banks: Bank[]; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(-source.balance))
  const [money, setMoney] = useState(newMoney)
  const { busy, error, save } = useSave(onDone)
  return (
    <Modal open busy={busy} onClose={onClose} title="El proveedor devolvió la plata" about={`${source.supplierName}, factura ${source.code}. Saldo a favor: ${pesos(-source.balance)}.`}
      footer={<><ErrorBox>{error}</ErrorBox><ModalButtons onClose={onClose} busy={busy} form="refund-form" label="Registrar" /></>}>
      <form id="refund-form" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); save("payables/refund", { type: source.type, id: source.id, amount: Number(amount), ...moneyBody(money) }, "Devolución del dinero registrada") }}>
        <div><label htmlFor="rf-amount" className={LABEL}>Cuánto devolvió</label><input id="rf-amount" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} /></div>
        <MoneyFields id="refund" value={money} onChange={setMoney} banks={banks} />
      </form>
    </Modal>
  )
}
