"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Settings2 } from "lucide-react"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { Pager } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { pesos } from "@/lib/sales-documents"

type Settings = { enabled: boolean; daysBefore: number[]; onDueDate: boolean; daysAfter: number[]; sendHour: number; message: string | null; email: string | null }
type Row = { id: number; code: string; customer: string; days: number; sentTo: string; balance: string; status: string; error: string | null; automatic: boolean; userName: string | null; createdAt: string }
type Skipped = { invoiceId: number; code: string; customer: string; balance: number; reason: "EXCLUDED" | "NO_EMAIL" }

const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")
const STATUS: Record<string, [string, string]> = {
  SENT: ["Enviado", "bg-emerald-100 text-emerald-800"], FAILED: ["No salió", "bg-red-100 text-red-800"], PENDING: ["Sin confirmar", "bg-amber-100 text-amber-800"],
}
const when = (days: number) => (days === 0 ? "El día del vencimiento" : `${Math.abs(days)} ${Math.abs(days) === 1 ? "día" : "días"} ${days < 0 ? "antes" : "después"}`)
const moment = (iso: string) => new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" })
const hour = (h: number) => `${h > 12 ? h - 12 : h}:00 ${h < 12 ? "a. m." : "p. m."}`
const list = (days: number[]) => days.join(", ")

/** Recordatorios de cobro: cómo están, qué se envió y a quién no le pueden llegar. */
export function PaymentReminders() {
  const canSet = useCan()("company.manage")
  const [settings, setSettings] = useState<Settings | null>(null)
  const [history, setHistory] = useState<{ rows: Row[]; total: number; lastPage: number } | null>(null)
  const [skipped, setSkipped] = useState<Skipped[]>([])
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    apiJson("payment-reminders/settings").then((r) => setSettings(r.data)).catch((err) => setError(message(err)))
    apiJson("payment-reminders/skipped").then((r) => setSkipped(r.data)).catch(() => {})
  }, [])
  const load = useCallback(() => apiJson(`payment-reminders?page=${page}`).then((r) => setHistory(r.data)).catch((err) => setError(message(err))), [page])
  useEffect(() => { load() }, [load])

  if (error) return <p role="alert" className="p-4 text-sm text-red-600">{error}</p>
  if (!settings || !history) return <p className="p-4 text-sm text-gray-500">Cargando...</p>

  const stages = [
    settings.daysBefore.length && `${list(settings.daysBefore)} días antes`, settings.onDueDate && "el día del vencimiento", settings.daysAfter.length && `${list(settings.daysAfter)} días después`,
  ].filter(Boolean).join(" · ")

  return (
    <div className="space-y-6 p-1 sm:p-2">
      <section className="flex flex-wrap items-start gap-3 rounded-2xl border border-gray-200 p-4">
        <div className="min-w-0 flex-1 basis-64 text-sm">
          <p className="font-bold text-gray-900 flex flex-wrap items-center gap-2">Recordatorios automáticos
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${settings.enabled ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-gray-700"}`}>{settings.enabled ? "Encendidos" : "Apagados"}</span>
          </p>
          <p className="mt-1 text-gray-600">{settings.enabled ? `Salen a las ${hour(settings.sendHour)}: ${stages}.` : "Nadie recibe cobros automáticos hasta que los enciendas."}</p>
          <p className="mt-1 text-gray-600 break-words">{settings.email ? <>Salen desde <b>{settings.email}</b>.</> : <>Falta el correo de la empresa. {canSet && <Link href="/configuracion#correo" className="font-semibold text-[hsl(209,79%,35%)] underline">Conéctalo aquí</Link>}</>}</p>
        </div>
        {canSet && <Button variant="outline" onClick={() => setEditing(true)}><Settings2 className="h-4 w-4" /> Configurar</Button>}
      </section>

      {skipped.length > 0 && (
        <details className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <summary className="cursor-pointer font-semibold">{skipped.length === 1 ? "A 1 factura por cobrar" : `A ${skipped.length} facturas por cobrar`} no le llegan recordatorios</summary>
          <ul className="mt-3 max-h-60 overflow-y-auto divide-y divide-amber-200">
            {skipped.map((s) => (
              <li key={s.invoiceId} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
                <span className="min-w-0 break-words"><b>{s.code}</b> · {s.customer}</span>
                <span>{s.reason === "NO_EMAIL" ? "Sin correo" : "Pediste no escribirle"} · {pesos(s.balance)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <section>
        <h2 className="font-bold text-gray-900">Lo que se ha enviado</h2>
        {history.rows.length === 0 ? <p className="mt-2 text-sm text-gray-600">Todavía no se ha enviado ningún recordatorio.</p> : (
          <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-200">
            {history.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 p-4 text-sm">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-semibold text-gray-900 break-words">{r.code} · {r.customer}</p>
                  <p className="text-gray-600 break-words">{r.sentTo} · {when(r.days)}</p>
                  {r.status === "FAILED" && r.error && <p className="text-red-700">{r.error}</p>}
                  <p className="text-xs text-gray-500">{moment(r.createdAt)} · {r.automatic ? "Automático" : `Lo envió ${r.userName ?? "un usuario"}`}</p>
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
                  <span className="font-bold text-gray-900 tabular-nums">{pesos(r.balance)}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[r.status]?.[1]}`}>{STATUS[r.status]?.[0]}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager page={page} pages={history.lastPage} onChange={setPage} />
      </section>

      {editing && <SettingsDialog settings={settings} onClose={() => setEditing(false)} onSaved={(s) => { setSettings(s); setEditing(false) }} />}
    </div>
  )
}

function SettingsDialog({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: (s: Settings) => void }) {
  const [form, setForm] = useState({ enabled: settings.enabled, before: list(settings.daysBefore), onDueDate: settings.onDueDate, after: list(settings.daysAfter), sendHour: String(settings.sendHour), message: settings.message ?? "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const days = (text: string) => text.split(/[\s,;]+/).filter(Boolean).map(Number)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      const body = { enabled: form.enabled, daysBefore: days(form.before), onDueDate: form.onDueDate, daysAfter: days(form.after), sendHour: Number(form.sendHour), message: form.message }
      const { data } = await apiJson("payment-reminders/settings", { method: "PUT", body: JSON.stringify(body) })
      toast.success(data.enabled ? "Recordatorios encendidos" : "Recordatorios apagados")
      onSaved(data)
    } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Recordatorios de cobro</DialogTitle>
          <DialogDescription>Bi360 le escribe al cliente por las facturas que todavía debe. Una factura pagada o anulada no se cobra nunca.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <label className="flex items-start gap-2.5 text-sm font-semibold text-gray-900"><input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="mt-0.5 h-4 w-4" /> Enviar los recordatorios automáticamente</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rem-before" className={LABEL}>Días antes de vencer</label>
              <input id="rem-before" inputMode="numeric" value={form.before} onChange={(e) => set({ before: e.target.value })} className={FIELD} placeholder="3" />
            </div>
            <div>
              <label htmlFor="rem-after" className={LABEL}>Días después de vencer</label>
              <input id="rem-after" value={form.after} onChange={(e) => set({ after: e.target.value })} className={FIELD} placeholder="1, 8, 15, 30" />
            </div>
          </div>
          <p className="text-xs text-gray-500">Separa los días con comas. Déjalo vacío si no quieres ese aviso.</p>
          <label className="flex items-start gap-2.5 text-sm text-gray-800"><input type="checkbox" checked={form.onDueDate} onChange={(e) => set({ onDueDate: e.target.checked })} className="mt-0.5 h-4 w-4" /> También el día en que vence</label>
          <SelectField label="Hora de envío" value={form.sendHour} options={Array.from({ length: 11 }, (_, i) => [String(i + 7), hour(i + 7)])} onChange={(sendHour) => set({ sendHour })} />
          <div>
            <label htmlFor="rem-message" className={LABEL}>Tu mensaje <span className="font-normal text-gray-500">(opcional)</span></label>
            <textarea id="rem-message" rows={3} maxLength={600} value={form.message} onChange={(e) => set({ message: e.target.value })} className={FIELD} placeholder="Te recordamos el pago que tienes pendiente con nosotros:" />
            <p className="mt-1 text-xs text-gray-500">Después de tu mensaje van las facturas, el total y las cuentas donde te pueden pagar.</p>
          </div>
          <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-700">La ley solo deja cobrar de lunes a viernes de 7 a. m. a 7 p. m. y los sábados de 8 a. m. a 3 p. m. Lo que caiga en domingo o festivo sale el siguiente día hábil, y cada cliente recibe máximo un correo al día.</p>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Guardando..." : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
