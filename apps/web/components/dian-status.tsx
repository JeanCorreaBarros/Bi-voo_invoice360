"use client"

import toast from "react-hot-toast"
import { api } from "@/lib/api-client"

export type DianDoc = {
  id: number; kind: string; number: string; status: string; message: string | null; errors: string[] | null; trackId: string | null
  createdAt: string; total: number; emailedTo?: string | null
}

export async function download(path: string, name: string) {
  try {
    const url = URL.createObjectURL(await (await api(path)).blob())
    const link = document.createElement("a")
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
  } catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo descargar") }
}
export const downloadXml = (id: number, number: string) => download(`dian/documents/${id}/xml`, `${number}.xml`)
export const downloadNote = (path: string, id: number) => download(`dian/notes/${path}/${id}/pdf`, `${path === "credito" ? "NC" : "ND"}${id}.pdf`)

const LABELS: Record<string, [string, string]> = {
  ACCEPTED: ["Aceptada", "bg-emerald-100 text-emerald-800"],
  REJECTED: ["Rechazada", "bg-red-100 text-red-700"],
  PENDING: ["Sin respuesta", "bg-amber-100 text-amber-800"],
}

export function DianBadge({ status }: { status: string }) {
  const [label, color] = LABELS[status] ?? ["Sin enviar", "bg-gray-100 text-gray-600"]
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${color}`}>{label}</span>
}

/** Estado de un documento en la DIAN y los motivos que dio. */
export function DianStatus({ doc, showNumber }: { doc: Pick<DianDoc, "status" | "message" | "errors"> & { number?: string }; showNumber?: boolean }) {
  const errors = doc.errors ?? []
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-center gap-2">{showNumber && <b className="text-gray-900">{doc.number}</b>}<DianBadge status={doc.status} /></p>
      {doc.status !== "ACCEPTED" && doc.message && <p className="mt-1 text-gray-700 break-words">{doc.message}</p>}
      {errors.length > 0 && (doc.status === "ACCEPTED" ? (
        <details className="mt-1 text-xs text-gray-600">
          <summary className="cursor-pointer">Observaciones</summary>
          <ul className="mt-1 list-disc pl-4 space-y-0.5 break-words">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </details>
      ) : <ul className="mt-1 list-disc pl-4 text-xs text-red-700 space-y-0.5 break-words">{errors.map((e) => <li key={e}>{e}</li>)}</ul>)}
    </div>
  )
}
