"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FIELD, LABEL } from "@/components/party-fields"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { DianStatus, downloadXml, type DianDoc } from "@/components/dian-status"
import type { Invoice } from "@/lib/invoice-data"

type Doc = {
  mode: string; ticket: boolean; environment: string; status: string; documentId: number | null; sent: DianDoc[]; registered: boolean; cufe: string | null; number: string | null; emailedAt: string | null; emailedTo: string | null
  history: { id: string; action: string; number: string | null; cufe: string | null; detail: string | null; user: string | null; createdAt: string }[]
}
const moment = (iso: string) => new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })

/** Estado de la factura ante la DIAN y último envío por correo. `version` obliga a recargar. */
export function InvoiceDian({ invoice, version, onChanged }: { invoice: Invoice; version: number; onChanged: () => void }) {
  const can = useCan()
  const [doc, setDoc] = useState<Doc | null>(null)
  const [dialog, setDialog] = useState<"add" | "remove" | null>(null)
  const [form, setForm] = useState({ number: "", cufe: "", reason: "" })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let current = true
    setDoc(null)
    apiJson(`electronic-invoicing/invoices/${invoice.id}`).then((r) => current && setDoc(r.data)).catch(() => {})
    return () => { current = false }
  }, [invoice.id, version])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await apiJson(`electronic-invoicing/invoices/${invoice.id}/cufe`, {
        method: dialog === "add" ? "POST" : "DELETE",
        body: JSON.stringify(dialog === "add" ? { number: form.number, cufe: form.cufe } : { reason: form.reason }),
      })
      setDoc(res.data)
      toast.success(dialog === "add" ? "CUFE registrado" : "CUFE quitado")
      setDialog(null)
      onChanged()
    } catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo guardar") }
    finally { setSaving(false) }
  }
  const send = async () => {
    setSaving(true)
    try {
      const { data } = await apiJson(`dian/invoices/${invoice.id}/send`, { method: "POST" })
      if (data.status === "ACCEPTED") toast.success(`La DIAN aceptó ${doc?.ticket ? "el tiquete" : "la factura"}`)
      else toast.error(data.status === "REJECTED" ? `La DIAN rechazó ${doc?.ticket ? "el tiquete" : "la factura"}: mira los motivos` : "La DIAN no contestó. Consulta de nuevo en unos minutos")
      onChanged()
    } catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo enviar", { duration: 9000 }) }
    finally {
      setDoc((await apiJson(`electronic-invoicing/invoices/${invoice.id}`).catch(() => ({ data: doc }))).data)
      setSaving(false)
    }
  }
  const open = (d: "add" | "remove") => { setForm({ number: "", cufe: "", reason: "" }); setDialog(d) }

  if (!doc) return null
  const canSend = doc.mode === "OWN_SOFTWARE" && doc.environment === "PRODUCTION" && !doc.registered && can("invoice.update") && invoice.status !== "Cancelled" && invoice.status !== "Draft"
  const last = doc.sent[0]
  const canRegister = doc.mode === "DIAN_FREE" && !doc.registered && can("invoice.update") && invoice.status !== "Cancelled" && invoice.status !== "Draft"
  const showDian = doc.registered || canRegister || canSend || Boolean(last) || doc.history.length > 0
  if (!showDian && !doc.emailedAt) return null

  return (
    <div className="mt-4 rounded-xl border border-gray-200 p-4 text-sm space-y-3">
      {doc.emailedAt && <p className="text-gray-600 break-words">Enviada por correo a {doc.emailedTo} el {moment(doc.emailedAt)}</p>}
      {showDian && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-bold text-gray-900">{doc.registered ? `${doc.ticket ? "Tiquete POS electrónico" : "Factura electrónica"} ${doc.number}` : canSend ? "Sin validar por la DIAN" : doc.ticket ? "Tiquete POS sin enviar a la DIAN" : "Sin factura electrónica de la DIAN"}</p>
            {doc.registered && <p className="text-xs text-gray-600 break-all">{doc.ticket ? "CUDE" : "CUFE"} {doc.cufe}</p>}
            {last && (last.status !== "ACCEPTED" || (last.errors?.length ?? 0) > 0) && <div className="mt-2"><DianStatus doc={last} /></div>}
          </div>
          {canRegister && <Button size="sm" variant="outline" onClick={() => open("add")}>Registrar CUFE</Button>}
          {canSend && <Button size="sm" disabled={saving} onClick={send} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{saving ? "Esperando a la DIAN..." : doc.status === "PENDING" ? "Consultar a la DIAN" : last ? "Enviar de nuevo" : "Enviar a la DIAN"}</Button>}
          {doc.documentId && <Button size="sm" variant="outline" onClick={() => downloadXml(doc.documentId!, doc.number!)}>Descargar XML</Button>}
          {doc.registered && !doc.documentId && can("invoice.update") && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => open("remove")}>Quitar CUFE</Button>}
        </div>
      )}
      {doc.history.length > 1 && (
        <details>
          <summary className="cursor-pointer font-semibold text-gray-700">Historial ante la DIAN</summary>
          <ul className="mt-2 space-y-1 text-xs text-gray-600">
            {doc.history.map((h) => (
              <li key={h.id}>{moment(h.createdAt)} · {h.action === "REGISTERED" ? `Registró ${h.number}` : `Quitó el CUFE: ${h.detail}`}{h.user && ` · ${h.user}`}</li>
            ))}
          </ul>
        </details>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && !saving && setDialog(null)}>
        <DialogContent className="bg-white sm:max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{dialog === "add" ? `Registrar CUFE de la ${invoice.number}` : `Quitar el CUFE de la ${invoice.number}`}</DialogTitle>
            <DialogDescription>
              {dialog === "add"
                ? "Cópialos de la factura que hiciste en la página de la DIAN. Bi360 no puede comprobarlos: revisa que sean de este cliente y este valor. Después, la factura solo se corrige con notas."
                : "Úsalo solo si lo escribiste en la factura equivocada. No anula nada en la DIAN y queda en el historial."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            {dialog === "add" ? (
              <>
                <div>
                  <label htmlFor="cufe-number" className={LABEL}>Número de la factura en la DIAN</label>
                  <input id="cufe-number" required maxLength={40} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} className={FIELD} placeholder="FE123" />
                </div>
                <div>
                  <label htmlFor="cufe-value" className={LABEL}>CUFE</label>
                  <textarea id="cufe-value" required rows={4} value={form.cufe} onChange={(e) => setForm({ ...form, cufe: e.target.value })} className={`${FIELD} h-auto py-2.5 break-all`} />
                  <p className="text-xs text-gray-500 mt-1">{form.cufe.replace(/\s/g, "").length} de 96 caracteres</p>
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="cufe-reason" className={LABEL}>¿Por qué lo quitas?</label>
                <input id="cufe-reason" required minLength={5} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={FIELD} />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving} className={dialog === "add" ? "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white" : "bg-red-600 hover:bg-red-700 text-white"}>
                {saving ? "Guardando..." : dialog === "add" ? "Registrar" : "Quitar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
