"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FIELD, LABEL } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"

/** Envía un documento en PDF al correo del cliente. `extra` es una casilla opcional que viaja en la petición. */
export function SendDocumentDialog({ path, title, about, email: initial, extra, open, onClose, onSent }: {
  path: string; title: string; about: string; email?: string; extra?: { key: string; label: string }; open: boolean; onClose: () => void; onSent: () => void
}) {
  const [email, setEmail] = useState("")
  const [checked, setChecked] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => { if (open) { setEmail(initial ?? ""); setChecked(false); setError("") } }, [open, path])

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setSending(true)
    setError("")
    try {
      const res = await apiJson(path, { method: "POST", body: JSON.stringify({ email: email.trim(), ...(extra ? { [extra.key]: checked } : {}) }) })
      toast.success(res.message)
      onClose()
      onSent()
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo enviar") }
    finally { setSending(false) }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !sending && onClose()}>
      <DialogContent className="bg-white sm:max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <form onSubmit={send} className="space-y-4">
          <div>
            <label htmlFor="send-email" className={LABEL}>Correo del cliente</label>
            <input id="send-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} disabled={sending} />
          </div>
          {extra && (
            <label className="flex items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={sending} className="h-4 w-4" /> {extra.label}
            </label>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
            <Button type="submit" disabled={sending} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{sending ? "Enviando..." : "Enviar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SendInvoiceDialog({ invoice, ...rest }: {
  invoice: { id: string; number: string; customer: string; email?: string }; open: boolean; onClose: () => void; onSent: () => void
}) {
  return (
    <SendDocumentDialog
      {...rest} path={`invoice-documents/${invoice.id}/email`} email={invoice.email} title="Enviar factura por correo"
      about={`${invoice.customer} recibe el PDF de la ${invoice.number}, con el valor y las cuentas para pagar.`}
    />
  )
}
