"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Code, Download, Mail } from "lucide-react"
import { DianStatus, downloadNote, downloadXml } from "@/components/dian-status"
import { SendDocumentDialog } from "@/components/send-invoice-dialog"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"

export type NoteDian = { id: number; number: string; status: string; message: string | null; errors: string[] | null; emailedTo: string | null }
type Note = { id: number; invoice: { orderPrefix: string; orderId: number; orderReceiverName: string; orderReceiverEmail: string | null; dianStatus: string }; dianDocuments: NoteDian[] }

/** ¿Se puede enviar la nota? Depende de si lo que ajusta es factura o tiquete. */
export function useNoteSending() {
  const can = useCan()
  const [outbox, setOutbox] = useState<{ mode: string; environment: string; posEnvironment: string; posPrefixes: string[] } | null>(null)
  useEffect(() => { if (can("document.manage")) apiJson("dian/outbox").then((r) => setOutbox(r.data)).catch(() => {}) }, [])
  return (prefix: string) => outbox?.mode === "OWN_SOFTWARE" && (outbox.posPrefixes.includes(prefix) ? outbox.posEnvironment : outbox.environment) === "PRODUCTION"
}

/** PDF, correo y envío a la DIAN de una nota crédito o débito. */
export function NoteActions({ kind, note, canSend, onChanged }: { kind: "credito" | "debito"; note: Note; canSend: boolean; onChanged: () => void }) {
  const can = useCan()
  const [busy, setBusy] = useState(false)
  const [mailing, setMailing] = useState(false)
  const last = note.dianDocuments[0]
  const name = kind === "credito" ? "nota crédito" : "nota débito"
  const code = `${kind === "credito" ? "NC" : "ND"}${note.id}`
  const sendable = canSend && can("document.manage") && last?.status !== "ACCEPTED" && ["ACCEPTED", "REGISTERED"].includes(note.invoice.dianStatus)

  const send = async () => {
    setBusy(true)
    try {
      const { data } = await apiJson(`dian/notes/${kind}/${note.id}/send`, { method: "POST" })
      if (data.status === "ACCEPTED") toast.success(`La DIAN aceptó la ${name}`)
      else toast.error(data.status === "REJECTED" ? `La DIAN rechazó la ${name}: mira los motivos` : "La DIAN no contestó. Consulta de nuevo en unos minutos")
    } catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo enviar", { duration: 9000 }) }
    finally { setBusy(false); onChanged() }
  }

  return (
    <div className="min-w-44 space-y-1.5">
      {last && <DianStatus doc={last} />}
      <div className="flex items-center gap-1">
        {sendable && <Button size="sm" variant="outline" onClick={send} disabled={busy}>{busy ? "Esperando..." : last?.status === "PENDING" ? "Consultar" : "Enviar a la DIAN"}</Button>}
        <Button size="icon" variant="ghost" title="Descargar PDF" aria-label={`Descargar PDF de la ${code}`} onClick={() => downloadNote(kind, note.id)}><Download className="h-4 w-4" /></Button>
        {last?.status === "ACCEPTED" && <Button size="icon" variant="ghost" title="Descargar XML" aria-label={`Descargar XML de la ${code}`} onClick={() => downloadXml(last.id, last.number)}><Code className="h-4 w-4" /></Button>}
        {can("document.manage") && <Button size="icon" variant="ghost" title="Enviar por correo" aria-label={`Enviar la ${code} por correo`} onClick={() => setMailing(true)}><Mail className="h-4 w-4" /></Button>}
      </div>
      <SendDocumentDialog
        path={`dian/notes/${kind}/${note.id}/email`} title={`Enviar ${name} por correo`} email={note.invoice.orderReceiverEmail ?? ""}
        about={`${note.invoice.orderReceiverName} recibe la ${code} de la factura ${note.invoice.orderPrefix}-${note.invoice.orderId}.`}
        open={mailing} onClose={() => setMailing(false)} onSent={onChanged}
      />
    </div>
  )
}
