"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Code, Search, Trash2, Upload } from "lucide-react"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, Modal, ModalButtons, PRIMARY, PageTitle, Pager, PurchasePage, Tabs, saveFile, useDelayed } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { useAuth } from "@/lib/auth-context"
import { sellsProducts } from "@/lib/nav-access"
import { api, apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorMessage, type EventCode, type Received } from "@/lib/purchases"
import { pesos, units } from "@/lib/sales-documents"

type Person = { documentType: string; document: string; firstName: string; lastName: string; job: string; area: string }
type Filter = "" | "confirm" | "register"
type Result = { data: Received[]; total: number; totalPages: number; counts: { toConfirm: number; toRegister: number }; canSend: boolean; lastPerson: Partial<Person> | null; claims: Record<string, string> }

const DOCUMENTS = [["13", "Cédula de ciudadanía"], ["22", "Cédula de extranjería"], ["41", "Pasaporte"], ["48", "Permiso por protección temporal"], ["47", "Permiso especial de permanencia"]]
const EVENT_LABEL: Record<EventCode, string> = { "030": "Recibí la factura", "032": "Recibí el producto o servicio", "033": "La acepto", "031": "La reclamo" }
const STATES = { NONE: ["gray", "Sin avisar"], ACKNOWLEDGED: ["amber", "Factura recibida"], RECEIVED: ["green", "Confirmada"], ACCEPTED: ["green", "Aceptada"], CLAIMED: ["red", "Reclamada"] } as const

export default function ReceivedInvoicesPage() {
  const can = useCan()
  const [filter, setFilter] = useState<Filter>("")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState("")
  const [opened, setOpened] = useState<number | null>(null)
  const [uploads, setUploads] = useState<{ name: string; error: string }[]>([])
  const [uploading, setUploading] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const turn = useRef(0)
  const term = useDelayed(search)

  const load = useCallback(async () => {
    const mine = ++turn.current
    try {
      const data = await apiJson(`received-invoices?page=${page}&filter=${filter}&search=${encodeURIComponent(term)}`)
      if (mine === turn.current) { setResult(data); setError("") }
    } catch (err) { if (mine === turn.current) setError(errorMessage(err)) }
  }, [page, filter, term])
  useEffect(() => { load() }, [load])

  const upload = async (files: File[]) => {
    const failed: { name: string; error: string }[] = []
    let saved = 0
    for (const [i, file] of files.entries()) {
      setUploading(files.length > 1 ? `Leyendo ${i + 1} de ${files.length}...` : "Leyendo...")
      const body = new FormData()
      body.set("file", file)
      try { await api("received-invoices", { method: "POST", body }); saved++ } catch (err) { failed.push({ name: file.name, error: errorMessage(err) }) }
    }
    setUploading(""); setUploads(failed)
    if (input.current) input.current.value = ""
    if (saved) { toast.success(saved === 1 ? "Factura subida" : `${saved} facturas subidas`); setPage(1); load() }
  }

  const manage = can("purchase.manage")
  const current = result?.data.find((r) => r.id === opened) ?? null
  return (
    <PurchasePage>
      <PageTitle title="Facturas recibidas" about="Sube el archivo que te manda el proveedor: se llena sola la compra o el gasto y le confirmas a la DIAN">
        {manage && (
          <>
            <input ref={input} type="file" multiple accept=".xml,.zip" className="hidden" aria-label="Archivos de las facturas" onChange={(e) => upload([...(e.target.files ?? [])])} />
            <Button className={`h-11 rounded-xl ${PRIMARY}`} disabled={Boolean(uploading)} onClick={() => input.current?.click()}><Upload className="h-4 w-4" /> {uploading || "Subir facturas"}</Button>
          </>
        )}
      </PageTitle>
      {uploads.length > 0 && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">{uploads.length === 1 ? "No se pudo subir un archivo" : `No se pudieron subir ${uploads.length} archivos`}</p>
          <ul className="mt-1 space-y-1">{uploads.map((u, i) => <li key={i} className="break-words"><b>{u.name}:</b> {u.error}</li>)}</ul>
          <button type="button" onClick={() => setUploads([])} className="mt-2 font-semibold underline">Entendido</button>
        </div>
      )}
      {result && result.counts.toConfirm > 0 && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><b>{result.counts.toConfirm === 1 ? "Falta confirmar una factura a crédito." : `Falta confirmar ${result.counts.toConfirm} facturas a crédito.`}</b> Para usarlas como soporte del IVA y del gasto, la DIAN pide avisarle que recibiste la factura y el producto o servicio.</p>
      )}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <Tabs<Filter> label="Qué ver" value={filter} onChange={(f) => { setFilter(f); setPage(1) }} options={[["", "Todas"], ["register", `Por registrar${result ? ` (${result.counts.toRegister})` : ""}`], ["confirm", `Por confirmar${result ? ` (${result.counts.toConfirm})` : ""}`]]} />
        <div className="relative flex-1 sm:max-w-sm sm:ml-auto">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-gray-400" aria-hidden />
          <input aria-label="Buscar factura" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} placeholder="Proveedor, NIT o número" className={`${FIELD} pl-9`} />
        </div>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!result ? !error && <p className="py-12 text-center text-sm text-gray-600">Cargando...</p> : result.data.length === 0 ? (
        <Empty>{term || filter ? "No hay facturas para mostrar." : "Sube el archivo .zip o .xml que llega al correo con cada factura electrónica. El PDF no sirve: no trae los datos."}</Empty>
      ) : (
        <>
          <ul className={`${CARD} divide-y divide-gray-100`}>
            {result.data.map((r) => (
              <li key={r.id} className="p-4 sm:px-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center lg:gap-6">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 break-words">{r.supplierName}</p>
                  <p className="text-sm text-gray-600">Factura {r.number} · {formatDay(r.day)}{r.isCredit ? r.dueDay ? ` · a crédito, vence ${formatDay(r.dueDay)}` : " · a crédito" : " · de contado"}</p>
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.isTest && <Badge tone="red">De prueba</Badge>}
                    {r.purchase ? <Badge tone="green">Registrada en {r.purchase.kind === "EXPENSE" ? "Gastos" : "Compras"}</Badge> : <Badge tone="amber">Por registrar</Badge>}
                    {r.applies && (r.needsConfirmation || r.state !== "NONE") && <Badge tone={r.needsConfirmation && r.state === "NONE" ? "amber" : STATES[r.state][0]}>{r.needsConfirmation && r.state === "NONE" ? "Por confirmar" : STATES[r.state][1]}</Badge>}
                  </p>
                </div>
                <b className="text-gray-900 tabular-nums lg:text-right">{pesos(r.total)}</b>
                <div className="flex flex-wrap gap-2 lg:justify-end">
                  {!r.purchase && <RegisterButtons id={r.id} />}
                  <Button size="sm" variant="outline" onClick={() => setOpened(r.id)} aria-label={`Ver la factura ${r.number}`}>Ver y avisar</Button>
                </div>
              </li>
            ))}
          </ul>
          <Pager page={page} pages={result.totalPages} onChange={setPage} />
        </>
      )}
      {current && result && <Detail invoice={current} info={result} onClose={() => setOpened(null)} onChanged={load} />}
    </PurchasePage>
  )
}

function RegisterButtons({ id }: { id: number }) {
  const can = useCan()
  const user = useAuth().user
  if (!can("purchase.manage")) return null
  return (
    <>
      {sellsProducts(user) && <Button asChild size="sm" variant="outline"><Link href={`/compras?recibida=${id}`}>Es una compra</Link></Button>}
      <Button asChild size="sm" variant="outline"><Link href={`/gastos?recibida=${id}`}>Es un gasto</Link></Button>
    </>
  )
}

/** La factura, lo que ya se le avisó a la DIAN y lo que sigue. */
function Detail({ invoice: r, info, onClose, onChanged }: { invoice: Received; info: Result; onClose: () => void; onChanged: () => Promise<void> }) {
  const can = useCan()
  const [codes, setCodes] = useState<EventCode[]>([])
  const [claimCode, setClaimCode] = useState("")
  const [person, setPerson] = useState<Person>(() => ({ documentType: "13", document: "", firstName: "", lastName: "", job: "", area: "", ...Object.fromEntries(Object.entries(info.lastPerson ?? {}).map(([k, v]) => [k, v ?? ""])) }))
  const [external, setExternal] = useState(false)
  const [day, setDay] = useState(today())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const manage = can("purchase.manage")
  const mark = external || !info.canSend

  // El orden lo exige la DIAN: factura, producto, y al final se acepta o se reclama.
  const has = (code: EventCode) => codes.includes(code)
  const done = (code: EventCode) => r.events.some((e) => e.code === code && e.status === "ACCEPTED")
  const options = (["030", "032", "033", "031"] as EventCode[]).filter((c) => !done(c))
  const allowed = (code: EventCode) => code === "030" || (code === "032" ? done("030") || has("030") : done("032") || has("032"))
  const toggle = (code: EventCode) => setCodes((list) => {
    if (list.includes(code)) return list.filter((c) => c !== code && !(code === "030") && !(code === "032" && c !== "030"))
    return [...list.filter((c) => !(["033", "031"].includes(code) && ["033", "031"].includes(c))), code]
  })
  const needsPerson = !mark && (has("030") || has("032"))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (has("033") && !mark && !window.confirm("Al aceptarla ya no la puedes reclamar. ¿Aceptar la factura?")) return
    setBusy(true); setError("")
    try {
      const { data } = await apiJson(`received-invoices/${r.id}/events${mark ? "/mark" : ""}`, { method: "POST", body: JSON.stringify({ codes, claimCode, ...(mark ? { date: day } : { person }) }) })
      await onChanged()
      setCodes([]); setClaimCode("")
      if (mark) toast.success("Quedó anotado")
      else if (data.sent) toast.success("La DIAN recibió el aviso")
      else setError(data.result.message)
    } catch (err) { setError(errorMessage(err)); onChanged() } finally { setBusy(false) }
  }
  const act = async (path: string, question: string, close = false) => {
    if (!window.confirm(question)) return
    setBusy(true); setError("")
    try { await apiJson(path, { method: "DELETE" }); await onChanged(); if (close) onClose() } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const file = (path: string, name: string) => saveFile(path, name).catch((err) => toast.error(errorMessage(err)))
  const text = (key: keyof Person, label: string, optional = false) => (
    <div><label htmlFor={`ri-${key}`} className={LABEL}>{label}{optional && " (opcional)"}</label><input id={`ri-${key}`} maxLength={100} value={person[key]} onChange={(e) => setPerson({ ...person, [key]: e.target.value })} className={FIELD} /></div>
  )

  const canAct = manage && r.applies && r.next.length > 0
  return (
    <Modal open wide busy={busy} onClose={onClose} title={`Factura ${r.number}`} about={`${r.supplierName} · NIT ${r.supplierNit}`}
      footer={<><ErrorBox>{error}</ErrorBox>{canAct ? <ModalButtons onClose={onClose} busy={busy} form="event-form" label={mark ? "Anotar" : "Avisar a la DIAN"} working={mark ? "Guardando..." : "Enviando..."} disabled={!codes.length || (has("031") && !claimCode)} /> : <div className="text-right"><Button variant="outline" onClick={onClose}>Cerrar</Button></div>}</>}>
      <ul className="divide-y divide-gray-100 text-sm">
        {r.lines.map((l) => <li key={l.line} className="py-2 flex justify-between gap-4"><span className="min-w-0 break-words text-gray-800">{units(l.quantity)} × {l.description}</span><span className="tabular-nums whitespace-nowrap text-gray-900">{pesos(l.total)}</span></li>)}
      </ul>
      <dl className="text-sm text-gray-700 border-t border-gray-200 pt-3 space-y-1">
        <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{pesos(r.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>Impuestos</dt><dd className="tabular-nums">{pesos(r.tax)}</dd></div>
        <div className="flex justify-between text-base font-bold text-gray-900"><dt>Total</dt><dd className="tabular-nums">{pesos(r.total)}</dd></div>
      </dl>
      {!r.validated && <p className="text-sm text-amber-900">El archivo no trae la validación de la DIAN. Búscala en el portal de la DIAN antes de registrarla.</p>}
      <div className="flex flex-wrap gap-2">
        {!r.purchase && <RegisterButtons id={r.id} />}
        <Button size="sm" variant="ghost" onClick={() => file(`received-invoices/${r.id}/xml`, `${r.number}.xml`)}><Code className="h-4 w-4" /> Archivo</Button>
        {manage && !r.purchase && <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => act(`received-invoices/${r.id}`, `¿Quitar la factura ${r.number}? La puedes volver a subir.`, true)}><Trash2 className="h-4 w-4" /> Quitar</Button>}
      </div>

      <section className="border-t border-gray-200 pt-4 space-y-3">
        <h3 className="font-bold text-gray-900">Avisos a la DIAN</h3>
        {!r.applies && <p className="text-sm text-gray-600">Un tiquete POS no lleva avisos.</p>}
        {r.applies && !r.isCredit && r.events.length === 0 && <p className="text-sm text-gray-600">Es de contado: no es obligatorio avisar.</p>}
        {r.events.length > 0 && (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 px-4 text-sm">
            {r.events.map((e) => (
              <li key={e.id} className="py-2.5">
                <p className="flex flex-wrap items-center justify-between gap-2"><b className="text-gray-900">{e.name}</b>{e.status === "ACCEPTED" ? <Badge tone="green">{e.external ? "Hecho en la DIAN" : "Recibido por la DIAN"}</Badge> : e.status === "PENDING" ? <Badge tone="amber">Sin respuesta</Badge> : <Badge tone="red">No entró</Badge>}</p>
                {e.claim && <p className="text-gray-700">{e.claim}</p>}
                {e.status !== "ACCEPTED" && [e.message, ...e.errors].filter((m, i, all) => m && all.indexOf(m) === i).map((m) => <p key={m} className="text-gray-700 break-words">{m}</p>)}
                <p className="text-xs text-gray-600">{formatDay(e.issuedAt ?? e.createdAt)}{e.user && ` · ${e.user}`}{e.person && ` · recibió ${e.person}`}</p>
                <p className="flex gap-3">
                  {e.hasXml && <button type="button" className="text-xs font-semibold text-[hsl(209,79%,30%)] hover:underline" onClick={() => file(`received-invoices/events/${e.id}/xml`, `aviso_${e.id}.xml`)}>Archivo del aviso</button>}
                  {manage && e.external && <button type="button" disabled={busy} className="text-xs font-semibold text-red-700 hover:underline" onClick={() => act(`received-invoices/events/${e.id}`, "¿Quitar esta anotación?")}>Quitar</button>}
                </p>
              </li>
            ))}
          </ul>
        )}
        {canAct && (
          <form id="event-form" noValidate onSubmit={submit} className="space-y-4">
            <fieldset className="space-y-2 text-sm text-gray-800">
              <legend className={LABEL}>¿Qué le quieres avisar?</legend>
              {options.map((code) => (
                <label key={code} className={`flex items-center gap-2 ${allowed(code) ? "" : "text-gray-400"}`}><input type="checkbox" className="h-4 w-4" checked={has(code)} disabled={!allowed(code)} onChange={() => toggle(code)} /> {EVENT_LABEL[code]}</label>
              ))}
              <p className="text-xs text-gray-600">Van en ese orden. Si no la aceptas ni la reclamas, a los tres días hábiles de recibir el producto o servicio queda aceptada.</p>
            </fieldset>
            {has("031") && <SelectField label="Motivo del reclamo" value={claimCode} options={Object.entries(info.claims)} onChange={setClaimCode} />}
            {info.canSend && <label className="flex items-center gap-2 text-sm text-gray-800"><input type="checkbox" className="h-4 w-4" checked={external} onChange={(e) => setExternal(e.target.checked)} /> Ya lo hice en la página de la DIAN: solo anotarlo</label>}
            {!info.canSend && <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">Aquí solo queda anotado lo que hagas en la página de la DIAN. Para avisar desde Bi360 necesitas certificado digital y encender los avisos en <Link href="/configuracion#dian" className="font-semibold underline">Configuración → Factura electrónica</Link>.</p>}
            {mark && codes.length > 0 && <div><label htmlFor="ri-day" className={LABEL}>¿Qué día lo hiciste?</label><input id="ri-day" type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} className={FIELD} /></div>}
            {needsPerson && (
              <fieldset className="rounded-xl border border-gray-200 p-4 space-y-4">
                <legend className="px-1 text-sm font-semibold text-gray-900">Quién la recibió en tu empresa</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {text("firstName", "Nombre")}{text("lastName", "Apellido")}
                  <SelectField label="Tipo de documento" value={person.documentType} options={DOCUMENTS} onChange={(documentType) => documentType && setPerson({ ...person, documentType })} />
                  {text("document", "Número de documento")}{text("job", "Cargo", true)}{text("area", "Área", true)}
                </div>
              </fieldset>
            )}
          </form>
        )}
      </section>
    </Modal>
  )
}
