"use client"

import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api-client"
import { today } from "@/lib/dates"
import { EXPENSE_TAXES, METHODS, type Bank, type Money } from "@/lib/purchases"
import { readTax, taxLabel } from "@/lib/tax"

export const CARD = "bg-white rounded-2xl border border-gray-200"
export const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
export const LINK = "font-semibold text-[hsl(209,79%,30%)] hover:underline"

export function PurchasePage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <DashboardHeader />
      <main className="flex-1 w-full max-w-6xl mx-auto p-4 md:p-8 pb-28 lg:pb-8 space-y-5 min-w-0">{children}</main>
      <MobileBottomNav />
    </div>
  )
}

export function PageTitle({ title, about, children }: { title: string; about: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{title}</h1>
        <p className="text-sm text-gray-600">{about}</p>
      </div>
      {children && <div className="flex flex-wrap gap-2 w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{children}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto pb-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`h-10 shrink-0 px-4 rounded-xl text-sm font-semibold border whitespace-nowrap ${value === id ? "bg-[hsl(209,79%,27%)] border-transparent text-white" : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"}`}>{text}</button>
      ))}
    </div>
  )
}

const TONES = { green: "bg-emerald-50 text-emerald-800", amber: "bg-amber-50 text-amber-900", red: "bg-red-50 text-red-700", blue: "bg-blue-50 text-blue-800", gray: "bg-gray-100 text-gray-700" }
export const Badge = ({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) => <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${TONES[tone]}`}>{children}</span>

export const Empty = ({ children }: { children: ReactNode }) => <div className="py-14 px-6 text-center text-sm text-gray-600 bg-white rounded-2xl border border-dashed border-gray-300">{children}</div>
export const ErrorBox = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{children}</p> : null)

export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  if (pages <= 1) return null
  return (
    <div className="flex items-center justify-center gap-3 text-sm text-gray-700">
      <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Anterior</Button>
      Página {page} de {pages}
      <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>Siguiente</Button>
    </div>
  )
}

/** Ventana con el pie siempre a la vista. */
export function Modal({ open, title, about, onClose, busy = false, wide = false, footer, children }: {
  open: boolean; title: string; about?: string; onClose: () => void; busy?: boolean; wide?: boolean; footer?: ReactNode; children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={`bg-white w-[calc(100%-1.5rem)] ${wide ? "sm:max-w-2xl" : "sm:max-w-xl"} max-h-[calc(100vh-2rem)] p-0 gap-0 flex flex-col overflow-hidden`} {...(about ? {} : { "aria-describedby": undefined })}>
        <div className="px-5 py-4 border-b border-gray-100 pr-12">
          <DialogTitle className="text-lg font-bold text-gray-900 break-words">{title}</DialogTitle>
          {about && <DialogDescription className="text-sm text-gray-600 mt-1">{about}</DialogDescription>}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4 min-w-0">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-gray-100 bg-gray-50 space-y-3">{footer}</div>}
      </DialogContent>
    </Dialog>
  )
}
export const ModalButtons = ({ onClose, busy, form, label, working = "Guardando..." , disabled = false }: { onClose: () => void; busy: boolean; form: string; label: string; working?: string; disabled?: boolean }) => (
  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
    <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
    <Button type="submit" form={form} disabled={busy || disabled} className={PRIMARY}>{busy ? working : label}</Button>
  </div>
)

export const newMoney = (): Money => ({ method: "TRANSFER", bankAccountId: "", reference: "", date: today() })
export const moneyBody = (m: Money) => ({ method: m.method, bankAccountId: m.method === "CASH" ? null : m.bankAccountId || null, reference: m.reference, date: m.date })

/** Con qué se pagó. */
export function MoneyFields({ id, value, onChange, banks, withDate = true }: { id: string; value: Money; onChange: (v: Money) => void; banks: Bank[]; withDate?: boolean }) {
  const set = (patch: Partial<Money>) => onChange({ ...value, ...patch })
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <SelectField label="Medio de pago" value={value.method} options={METHODS} onChange={(method) => method && set({ method })} />
      {withDate && (
        <div>
          <label htmlFor={`${id}-date`} className={LABEL}>Fecha</label>
          <input id={`${id}-date`} type="date" max={today()} value={value.date} onChange={(e) => set({ date: e.target.value })} className={FIELD} />
        </div>
      )}
      {value.method !== "CASH" && banks.length > 0 && <SelectField label="Cuenta de banco" value={value.bankAccountId} options={banks.map((b) => [b.id, b.name])} empty="Sin indicar" onChange={(bankAccountId) => set({ bankAccountId })} />}
      <div>
        <label htmlFor={`${id}-ref`} className={LABEL}>Referencia (opcional)</label>
        <input id={`${id}-ref`} maxLength={120} value={value.reference} onChange={(e) => set({ reference: e.target.value })} className={FIELD} />
      </div>
    </div>
  )
}

/** Impuesto de un gasto; «Sin IVA» va de primero. */
export function ExpenseTaxSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD}>
      {[...(EXPENSE_TAXES.includes(value) ? [] : [value]), ...EXPENSE_TAXES].map((code) => <option key={code} value={code}>{code === "NONE" ? "Sin IVA" : taxLabel(readTax(code))}</option>)}
    </select>
  )
}

/** Espera a que se deje de escribir. */
export function useDelayed<T>(value: T, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t) }, [value, ms])
  return settled
}

export async function saveFile(path: string, name: string) {
  const url = URL.createObjectURL(await (await api(path)).blob())
  const a = document.createElement("a")
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}
