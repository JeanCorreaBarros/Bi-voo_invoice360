"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { CheckCircle2, Circle, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DianStatus, type DianDoc } from "@/components/dian-status"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { useHasModule } from "@/lib/access"
import { api, apiJson } from "@/lib/api-client"

type Check = { label: string; ok: boolean; hint?: string | null; tab?: string; href?: string }
type Certificate = {
  owner: string; issuer: string; serial: string; nitMatches: boolean; validFrom: string; validTo: string; daysLeft: number; completeChain: boolean
}
type Settings = {
  mode: string; environment: string; softwareId: string | null; testSetId: string | null; hasPin: boolean
  certificate: Certificate | null; testApprovedAt: string | null; checklist: Check[]
  support: Extra
  pos: Extra & { makerReady: boolean }
  payroll: Omit<Extra, "numbering">
  event: { environment: string; softwareId: string | null; hasPin: boolean }
}
type Extra = { environment: string; softwareId: string | null; hasPin: boolean; testSetId: string | null; numbering: TestNumbering; testApprovedAt: string | null }
type TestNumbering = { number: string; prefix: string; first: number; last: number; from: string; to: string }
// El documento soporte y el tiquete POS se habilitan aparte: otro set de pruebas y otro paso a producción.
type Scope = "invoice" | "support" | "pos" | "payroll"
type Choice = { prefix: string; from: number; to: number; number: string; current: boolean }
const TEXTS = {
  invoice: {
    set: "testSetId", approved: "Sigue con el paso 4.", invented: "no son ventas ni quedan en tus facturas.", real: "facturas reales", each: "factura o todas juntas",
    portal: "En el portal de la DIAN: pasa el software a producción, solicita la numeración de facturación electrónica y asóciale el prefijo a este software. Luego tráela aquí con su clave técnica.",
  },
  support: {
    set: "supportTestSetId", approved: "Ya puedes traer la numeración y empezar a enviar.", invented: "no son compras ni quedan en tus documentos.", real: "documentos soporte reales", each: "documento o todos juntos",
    portal: "En el portal de la DIAN: solicita la numeración de documento soporte (es distinta a la de facturas) y asóciale el prefijo a tu software. Luego tráela aquí.",
  },
  pos: {
    set: "posTestSetId", approved: "Ya puedes traer la numeración y empezar a enviar.", invented: "no son ventas ni quedan en tu caja.", real: "tiquetes reales", each: "",
    portal: "En el portal de la DIAN: solicita la numeración de documento equivalente electrónico para el POS y asóciale el prefijo a tu software. Luego tráela aquí y escoge cuál es.",
  },
  payroll: {
    set: "payrollTestSetId", approved: "Ya puedes empezar a enviar.", invented: "no son de tus empleados.", real: "nóminas reales", each: "",
    portal: "Cuando el portal de la DIAN muestre tu software habilitado, pásalo allí a producción. La nómina no necesita numeración de la DIAN: Bi360 la lleva.",
  },
}
const extraOf = (s: Settings, scope: Scope) => (scope === "support" ? s.support : scope === "pos" ? s.pos : scope === "payroll" ? s.payroll : s)

const MODES = [
  { value: "NONE", title: "Todavía no facturo electrónicamente", text: "Las facturas de Bi360 son un documento interno de cobro." },
  { value: "OWN_SOFTWARE", title: "Bi360 envía a la DIAN", text: "Haces la factura en Bi360 y la envías con un botón. Necesitas tu certificado digital en archivo (.p12 o .pfx), como el de Andes." },
  { value: "DIAN_FREE", title: "Uso la facturación gratuita de la DIAN", text: "Haces la factura en la página de la DIAN y anotas aquí su número y su CUFE. No necesitas comprar certificado." },
]
const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const day = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { dateStyle: "long" })

function Step({ number, title, done, children }: { number: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 p-4 sm:p-5">
      <h3 className="flex items-center gap-2.5 text-sm font-bold text-gray-900">
        {done
          ? <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" aria-label="Listo" />
          : <span className="h-6 w-6 shrink-0 rounded-full bg-[hsl(209,79%,27%)] text-white text-xs flex items-center justify-center">{number}</span>}
        {title}
      </h3>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

function CertificateStep({ current, onChanged }: { current: Certificate | null; onChanged: (s: Settings) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState("")
  const [replacing, setReplacing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const upload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return setError("Elige el archivo del certificado")
    setBusy(true)
    setError("")
    try {
      const body = new FormData()
      body.set("file", file)
      body.set("password", password)
      const { data } = await (await api("dian/certificate", { method: "POST", body })).json()
      onChanged(data)
      setFile(null); setPassword(""); setReplacing(false)
      toast.success("Certificado asociado a tu empresa")
    } catch (err) { setError(errorText(err)) }
    finally { setBusy(false) }
  }
  const remove = async () => {
    if (!window.confirm("¿Quitar el certificado? Bi360 deja de enviar a la DIAN hasta que subas otro.")) return
    setBusy(true)
    try { onChanged((await apiJson("dian/certificate", { method: "DELETE" })).data) }
    catch (err) { toast.error(errorText(err)) }
    finally { setBusy(false) }
  }

  const expired = current && current.daysLeft < 0
  return (
    <>
      {current && (
        <div className={`rounded-2xl border p-4 text-sm ${expired ? "border-red-200 bg-red-50" : "border-gray-200 bg-gray-50"}`}>
          <div className="flex items-start gap-3">
            <ShieldCheck className={`h-5 w-5 shrink-0 ${expired ? "text-red-600" : "text-emerald-600"}`} />
            <dl className="min-w-0 flex-1 space-y-1 text-gray-700 break-words">
              <div><dt className="inline font-semibold">A nombre de: </dt><dd className="inline">{current.owner}</dd></div>
              <div><dt className="inline font-semibold">Lo entregó: </dt><dd className="inline">{current.issuer}</dd></div>
              <div><dt className="inline font-semibold">{expired ? "Venció" : "Vence"}: </dt><dd className="inline">{day(current.validTo)}{!expired && ` (faltan ${current.daysLeft} días)`}</dd></div>
            </dl>
          </div>
          {!current.nitMatches && <p className="mt-3 text-amber-800">No encontramos el NIT de tu empresa en el certificado. Si es de otra empresa, la DIAN rechaza las facturas.</p>}
          {!expired && current.daysLeft <= 30 && <p className="mt-3 text-amber-800">Se vence pronto: renuévalo con tu proveedor y sube aquí el nuevo.</p>}
          {!current.completeChain && <p className="mt-3 text-amber-800">El archivo no trae los certificados de la entidad que lo emitió. Si la DIAN rechaza la firma, pide a tu proveedor el archivo con la cadena completa.</p>}
          {!replacing && (
            <div className="mt-3 flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)}>Cambiar</Button>
              <Button type="button" size="sm" variant="ghost" className="text-red-600" onClick={remove} disabled={busy}>Quitar</Button>
            </div>
          )}
        </div>
      )}
      {(!current || replacing) && (
        <form onSubmit={upload} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cert-file" className={LABEL}>Archivo del certificado</label>
              <input id="cert-file" type="file" accept=".p12,.pfx" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-gray-700 file:mr-3 file:h-11 file:rounded-xl file:border-0 file:bg-blue-50 file:px-4 file:font-semibold file:text-[hsl(209,79%,27%)]" />
              <p className="text-xs text-gray-500 mt-1">Termina en .p12 o .pfx.</p>
            </div>
            <div>
              <label htmlFor="cert-password" className={LABEL}>Contraseña del certificado</label>
              <input id="cert-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} autoComplete="new-password" />
              <p className="text-xs text-gray-500 mt-1">Se usa para abrirlo y no se guarda.</p>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Revisando..." : "Asociar certificado"}</Button>
            {replacing && <Button type="button" variant="outline" onClick={() => { setReplacing(false); setError("") }} disabled={busy}>Cancelar</Button>}
          </div>
        </form>
      )}
    </>
  )
}

const TESTS: Record<Scope, [string, string][]> = {
  invoice: [["INVOICE", "Facturas"], ["DEBIT_NOTE", "Notas débito"], ["CREDIT_NOTE", "Notas crédito"]],
  support: [["SUPPORT_DOCUMENT", "Documentos soporte"], ["SUPPORT_ADJUSTMENT", "Notas de ajuste"]],
  pos: [["POS_TICKET", "Tiquetes"], ["POS_DEBIT", "Notas débito"], ["POS_CREDIT", "Notas crédito"]],
  payroll: [["PAYROLL", "Nóminas"], ["PAYROLL_REPLACE", "Notas que reemplazan"], ["PAYROLL_DELETE", "Notas que eliminan"]],
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function TestsStep({ settings, onChanged, scope = "invoice" }: { settings: Settings; onChanged: (s: Settings) => void; scope?: Scope }) {
  const texts = TEXTS[scope]
  const { testSetId: savedSet, testApprovedAt } = extraOf(settings, scope)
  const [testSetId, setTestSetId] = useState(savedSet ?? "")
  const [amounts, setAmounts] = useState<Record<string, string>>({ INVOICE: "8", DEBIT_NOTE: "1", CREDIT_NOTE: "1", SUPPORT_DOCUMENT: "1", SUPPORT_ADJUSTMENT: "1", POS_TICKET: "1", POS_DEBIT: "1", POS_CREDIT: "1", PAYROLL: "4", PAYROLL_REPLACE: "2", PAYROLL_DELETE: "2" })
  const [docs, setDocs] = useState<DianDoc[]>([])
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")

  useEffect(() => { apiJson(`dian/tests?scope=${scope}`).then((r) => setDocs(r.data)).catch(() => {}) }, [scope])
  const waiting = docs.filter((d) => d.status === "PENDING" && d.trackId).length
  const accepted = docs.filter((d) => d.status === "ACCEPTED").length
  const reload = async () => onChanged((await apiJson("electronic-invoicing/settings")).data)

  const consult = async (times: number) => {
    let list: DianDoc[] = []
    for (let i = 0; i < times; i++) {
      setProgress("Consultando la respuesta de la DIAN...")
      list = (await apiJson("dian/tests/refresh", { method: "POST", body: JSON.stringify({ scope }) })).data
      setDocs(list)
      if (!list.some((d) => d.status === "PENDING" && d.trackId)) break
      if (i < times - 1) await pause(4000)
    }
  }
  const run = async (action: () => Promise<void>) => {
    setError("")
    try { await action(); await reload() }
    catch (err) { setError(errorText(err)); setDocs((await apiJson(`dian/tests?scope=${scope}`).catch(() => ({ data: docs }))).data) }
    finally { setProgress("") }
  }
  const start = (e: React.FormEvent) => {
    e.preventDefault()
    // Primero las facturas: las notas se apoyan en ellas.
    const queue = TESTS[scope].flatMap(([kind]) => Array<string>(Number(amounts[kind]) || 0).fill(kind))
    if (!queue.length) return setError("Escribe cuántos documentos te pide la DIAN")
    run(async () => {
      if (testSetId.trim() !== savedSet) await apiJson("electronic-invoicing/settings", { method: "PUT", body: JSON.stringify({ [texts.set]: testSetId }) })
      for (const [i, kind] of queue.entries()) {
        setProgress(`Enviando ${i + 1} de ${queue.length}...`)
        const { data } = await apiJson("dian/tests", { method: "POST", body: JSON.stringify({ kind }) })
        if (data.status === "SET_APPROVED") return
        setDocs((list) => [data, ...list])
        if (data.status === "REJECTED") break // el mismo error saldría en todos
      }
      await consult(5)
    })
  }

  return (
    <>
      {testApprovedAt && <p className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900"><b>La DIAN aprobó tu set de pruebas.</b> {texts.approved}</p>}
      <form onSubmit={start} className="space-y-4">
        <div>
          <label htmlFor={`dian-test-${scope}`} className={LABEL}>Identificador del set de pruebas</label>
          <input id={`dian-test-${scope}`} required value={testSetId} onChange={(e) => setTestSetId(e.target.value)} className={FIELD} autoComplete="off" />
          <p className="text-xs text-gray-500 mt-1">Está en el portal de habilitación de la DIAN, en el detalle de tu software. Allí mismo dice cuántos documentos te piden.</p>
        </div>
        <div className={`grid gap-3 items-end ${TESTS[scope].length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {TESTS[scope].map(([kind, label]) => (
            <div key={kind}>
              <label htmlFor={`test-${kind}`} className={LABEL}>{label}</label>
              <input id={`test-${kind}`} type="number" min={0} max={30} value={amounts[kind]} onChange={(e) => setAmounts({ ...amounts, [kind]: e.target.value })} className={FIELD} />
            </div>
          ))}
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!!progress} className={PRIMARY}>{progress || "Enviar pruebas"}</Button>
          {waiting > 0 && !progress && <Button type="button" variant="outline" onClick={() => run(() => consult(3))}>Consultar respuesta</Button>}
        </div>
        <p className="text-xs text-gray-500">Son documentos inventados{scope === "payroll" ? "" : " con la numeración de prueba de la DIAN"}: {texts.invented}</p>
      </form>
      {docs.length > 0 && (
        <div>
          <p className="text-sm text-gray-700">Aceptados: {accepted} · Rechazados: {docs.filter((d) => d.status === "REJECTED").length} · Sin respuesta: {docs.filter((d) => d.status === "PENDING").length}</p>
          <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-gray-100 rounded-2xl border border-gray-200">
            {docs.map((d) => <li key={d.id} className="p-3"><DianStatus doc={d} showNumber /></li>)}
          </ul>
        </div>
      )}
    </>
  )
}

function ProductionStep({ settings, onChanged, scope = "invoice", onGoTo }: { settings: Settings; onChanged: (s: Settings) => void; scope?: Scope; onGoTo?: (tab: string) => void }) {
  const texts = TEXTS[scope]
  const { environment, testApprovedAt } = extraOf(settings, scope)
  // La DIAN no dice cuál numeración es la del POS: la escoge quien la solicitó.
  const [choices, setChoices] = useState<Choice[] | null>(null)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [skipped, setSkipped] = useState<string[]>([])
  const live = environment === "PRODUCTION"

  const act = async (name: string, path: string, options: RequestInit) => {
    setBusy(name)
    setError("")
    try {
      const { data } = await apiJson(path, options)
      onChanged(data)
      return data
    } catch (err) { setError(errorText(err)) }
    finally { setBusy("") }
  }
  const numbering = async (prefix?: string) => {
    const data = await act("numbering", "dian/numbering", { method: "POST", body: JSON.stringify({ scope, prefix }) })
    if (!data) return
    if (data.result.choices) return setChoices(data.result.choices)
    setChoices(null)
    setSkipped(data.result.skipped)
    if (data.result.saved.length) toast.success(`Numeración lista: ${data.result.saved.join(", ")}`)
  }
  const production = () => {
    if (!testApprovedAt && !window.confirm("Todavía no vemos aprobado el set de pruebas. ¿Tu software ya aparece habilitado y en producción en el portal de la DIAN?")) return
    act("environment", "dian/environment", { method: "PUT", body: JSON.stringify({ environment: "PRODUCTION", scope }) })
  }

  return (
    <>
      <p className="text-sm text-gray-700">{texts.portal}</p>
      <div className="flex flex-wrap gap-3">
        {scope !== "payroll" && <Button type="button" variant="outline" onClick={() => numbering()} disabled={!!busy}>{busy === "numbering" ? "Consultando..." : "Traer numeración de la DIAN"}</Button>}
        {!live && <Button type="button" onClick={production} disabled={!!busy} className={PRIMARY}>{busy === "environment" ? "Guardando..." : `Empezar a enviar ${texts.real}`}</Button>}
      </div>
      {choices && (
        <div className="rounded-2xl border border-gray-200 p-4 text-sm">
          <p className="font-semibold text-gray-900">{choices.length ? "¿Cuál solicitaste para el POS?" : "La DIAN no muestra numeraciones asociadas a este software."}</p>
          <ul className="mt-2 divide-y divide-gray-100">
            {choices.map((c) => (
              <li key={c.prefix} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-gray-700"><b className="text-gray-900">{c.prefix}</b> del {c.from} al {c.to} · autorización {c.number}</span>
                <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => numbering(c.prefix)}>Usar para tiquetes</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {skipped.length > 0 && <p className="text-sm text-amber-800">No se guardó: {skipped.join("; ")}.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {live && scope === "pos" && <p className="text-sm text-emerald-800"><b>Los tiquetes ya se pueden enviar.</b> Falta elegir su numeración en <button type="button" onClick={() => onGoTo?.("pos")} className="font-semibold underline">Punto de venta</button>, si todavía no lo has hecho. Desde ahí cada venta sale sola.</p>}
      {live && scope === "payroll" && <p className="text-sm text-emerald-800"><b>La nómina ya se puede enviar.</b> Hazlo cada mes en <Link href="/nomina/electronica" className="font-semibold underline">Nómina electrónica</Link>.</p>}
      {live && ["invoice", "support"].includes(scope) && <p className="text-sm text-emerald-800"><b>Estás en producción.</b> Envía desde cada {texts.each} en <Link href="/envios-dian" className="font-semibold underline">Envíos a la DIAN</Link>.</p>}
    </>
  )
}

/** Habilitar el documento soporte, el tiquete POS o la nómina: usa el certificado y, si no tiene otro, el software de las facturas. */
function ExtraStep({ scope, intro, settings, onChanged, save, onGoTo }: { scope: "support" | "pos" | "payroll"; intro: string; settings: Settings; onChanged: (s: Settings) => void; save: (body: object) => Promise<void>; onGoTo: (tab: string) => void }) {
  const s = settings[scope]
  const id = { pos: "tpos", support: "sup", payroll: "tnom" }[scope]
  const numbers = "numbering" in s ? s.numbering : null
  const [own, setOwn] = useState(Boolean(s.softwareId))
  const [software, setSoftware] = useState({ softwareId: s.softwareId ?? "", pin: "" })
  const [numbering, setNumbering] = useState(() => Object.fromEntries(Object.entries(numbers ?? {}).map(([k, v]) => [k, String(v)])) as Record<keyof TestNumbering, string>)
  const live = s.environment === "PRODUCTION"
  const field = (key: keyof TestNumbering, label: string, type = "text") => (
    <div>
      <label htmlFor={`${id}-${key}`} className={LABEL}>{label}</label>
      <input id={`${id}-${key}`} required type={type} value={numbering[key]} onChange={(e) => setNumbering({ ...numbering, [key]: e.target.value })} className={FIELD} />
    </div>
  )

  return (
    <>
      <p className="text-sm text-gray-700">{intro}</p>
      <fieldset className="space-y-2 text-sm text-gray-800">
        <legend className={LABEL}>¿Con qué software lo registraste?</legend>
        <label className="flex items-center gap-2"><input type="radio" className="h-4 w-4" checked={!own} onChange={() => { setOwn(false); if (s.softwareId) save({ [`${scope}SoftwareId`]: "" }) }} /> Con el mismo de las facturas</label>
        <label className="flex items-center gap-2"><input type="radio" className="h-4 w-4" checked={own} onChange={() => setOwn(true)} /> Con otro</label>
      </fieldset>
      {own && (
        <form onSubmit={(e) => { e.preventDefault(); save({ [`${scope}SoftwareId`]: software.softwareId, [`${scope}Pin`]: software.pin }) }} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${id}-software`} className={LABEL}>Identificador del software</label>
              <input id={`${id}-software`} required value={software.softwareId} onChange={(e) => setSoftware({ ...software, softwareId: e.target.value })} className={FIELD} autoComplete="off" />
            </div>
            <div>
              <label htmlFor={`${id}-pin`} className={LABEL}>PIN del software</label>
              <input id={`${id}-pin`} type="password" required={!s.hasPin} value={software.pin} onChange={(e) => setSoftware({ ...software, pin: e.target.value })} className={FIELD} autoComplete="new-password" placeholder={s.hasPin ? "Guardado. Escribe otro para cambiarlo" : ""} />
            </div>
          </div>
          <Button type="submit" variant="outline">Guardar software</Button>
        </form>
      )}
      {!live && (
        <div className="border-t border-gray-100 pt-4 space-y-4">
          <h4 className="text-sm font-bold text-gray-900">Set de pruebas</h4>
          <TestsStep settings={settings} onChanged={onChanged} scope={scope} />
          {numbers && <details className="rounded-2xl border border-gray-200 p-4 text-sm">
            <summary className="cursor-pointer font-semibold text-gray-800">Numeración de las pruebas: {numbers.prefix} {numbers.first} a {numbers.last}</summary>
            <form onSubmit={(e) => { e.preventDefault(); save({ [`${scope}TestNumbering`]: { ...numbering, first: Number(numbering.first), last: Number(numbering.last) } }) }} className="mt-3 space-y-4">
              <p className="text-gray-600">Compárala con la que muestra el portal en el detalle del set de pruebas. Si es distinta, cópiala aquí: con otra numeración la DIAN rechaza las pruebas.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {field("number", "Número de autorización")}{field("prefix", "Prefijo")}
                {field("first", "Desde", "number")}{field("last", "Hasta", "number")}
                {field("from", "Vigente desde", "date")}{field("to", "Vigente hasta", "date")}
              </div>
              <Button type="submit" variant="outline">Guardar numeración</Button>
            </form>
          </details>}
        </div>
      )}
      <div className="border-t border-gray-100 pt-4 space-y-4">
        <h4 className="text-sm font-bold text-gray-900">Producción</h4>
        <ProductionStep settings={settings} onChanged={onChanged} scope={scope} onGoTo={onGoTo} />
      </div>
    </>
  )
}

/** Avisos sobre las facturas que mandan los proveedores. No llevan set de pruebas. */
function EventsStep({ settings, onChanged, save }: { settings: Settings; onChanged: (s: Settings) => void; save: (body: object) => Promise<void> }) {
  const s = settings.event
  const [own, setOwn] = useState(Boolean(s.softwareId))
  const [software, setSoftware] = useState({ softwareId: s.softwareId ?? "", pin: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const live = s.environment === "PRODUCTION"
  const turn = async () => {
    if (!live && !window.confirm("Los avisos que envíes quedan registrados en la DIAN y no se pueden borrar. ¿Encenderlos?")) return
    setBusy(true); setError("")
    try { onChanged((await apiJson("dian/environment", { method: "PUT", body: JSON.stringify({ environment: live ? "TEST" : "PRODUCTION", scope: "event" }) })).data) }
    catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <>
      <p className="text-sm text-gray-700">Para confirmarle a la DIAN, desde <Link href="/facturas-recibidas" className="font-semibold underline">Facturas recibidas</Link>, que te llegó la factura y el producto o servicio. Si el portal de la DIAN te pide registrar el software como «Recepción de factura electrónica», hazlo antes de encenderlos.</p>
      <fieldset className="space-y-2 text-sm text-gray-800">
        <legend className={LABEL}>¿Con qué software?</legend>
        <label className="flex items-center gap-2"><input type="radio" name="event-software" className="h-4 w-4" checked={!own} onChange={() => { setOwn(false); if (s.softwareId) save({ eventSoftwareId: "" }) }} /> Con el mismo de las facturas</label>
        <label className="flex items-center gap-2"><input type="radio" name="event-software" className="h-4 w-4" checked={own} onChange={() => setOwn(true)} /> Con otro</label>
      </fieldset>
      {own && (
        <form onSubmit={(e) => { e.preventDefault(); save({ eventSoftwareId: software.softwareId, eventPin: software.pin }) }} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label htmlFor="event-software-id" className={LABEL}>Identificador del software</label><input id="event-software-id" required value={software.softwareId} onChange={(e) => setSoftware({ ...software, softwareId: e.target.value })} className={FIELD} autoComplete="off" /></div>
            <div><label htmlFor="event-pin" className={LABEL}>PIN del software</label><input id="event-pin" type="password" required={!s.hasPin} value={software.pin} onChange={(e) => setSoftware({ ...software, pin: e.target.value })} className={FIELD} autoComplete="new-password" placeholder={s.hasPin ? "Guardado. Escribe otro para cambiarlo" : ""} /></div>
          </div>
          <Button type="submit" variant="outline">Guardar software</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {live && <p className="text-sm text-emerald-800"><b>Los avisos están encendidos.</b></p>}
      <Button type="button" disabled={busy} variant={live ? "outline" : "default"} className={live ? "" : PRIMARY} onClick={turn}>{busy ? "Guardando..." : live ? "Apagar los avisos" : "Encender los avisos"}</Button>
    </>
  )
}

/** Cómo factura la empresa ante la DIAN y qué le falta para hacerlo. */
export function ElectronicSettings({ onGoTo }: { onGoTo: (tab: string) => void }) {
  const hasDocuments = useHasModule("documents")
  const hasPos = useHasModule("pos")
  const hasPurchases = useHasModule("purchases")
  const hasPayroll = useHasModule("payroll")
  // Quien solo usa Compras no necesita habilitarse para facturar.
  const sells = [useHasModule("invoicing"), hasPos].some(Boolean)
  const [data, setData] = useState<Settings | null>(null)
  const [form, setForm] = useState({ softwareId: "", pin: "" })
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const apply = useCallback((s: Settings) => {
    setData(s)
    setForm({ softwareId: s.softwareId ?? "", pin: "" })
  }, [])
  useEffect(() => { apiJson("electronic-invoicing/settings").then((r) => apply(r.data)).catch((e) => setError(errorText(e))) }, [apply])

  const save = async (body: object) => {
    setSaving(true)
    try {
      apply((await apiJson("electronic-invoicing/settings", { method: "PUT", body: JSON.stringify(body) })).data)
      toast.success("Configuración guardada")
    } catch (err) { toast.error(errorText(err)) }
    finally { setSaving(false) }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando...</p>
  const missing = data.checklist.filter((c) => !c.ok).length
  const hasSoftware = Boolean(data.softwareId && data.hasPin)

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3" disabled={saving}>
        <legend className={LABEL}>¿Cómo factura tu empresa ante la DIAN?</legend>
        {MODES.map((m) => (
          <label key={m.value} className={`flex gap-3 rounded-2xl border p-4 cursor-pointer ${data.mode === m.value ? "border-[hsl(209,79%,35%)] bg-blue-50/50" : "border-gray-200 bg-white"}`}>
            <input type="radio" name="dian-mode" checked={data.mode === m.value} onChange={() => save({ mode: m.value })} className="mt-1 h-4 w-4 shrink-0" />
            <span><b className="text-sm text-gray-900">{m.title}</b><span className="block text-sm text-gray-600 mt-0.5">{m.text}</span></span>
          </label>
        ))}
      </fieldset>

      {data.mode === "OWN_SOFTWARE" && (
        <>
          <Step number={1} title="Software registrado en la DIAN" done={hasSoftware}>
            <form onSubmit={(e) => { e.preventDefault(); save(form) }} className="space-y-4">
              <p className="text-sm text-gray-700">En el portal de habilitación entra a Registro y habilitación → Documentos electrónicos → Factura electrónica, y registra el modo de operación «Software propio». Copia aquí lo que te entrega.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dian-software" className={LABEL}>Identificador del software</label>
                  <input id="dian-software" required value={form.softwareId} onChange={(e) => setForm({ ...form, softwareId: e.target.value })} className={FIELD} autoComplete="off" />
                </div>
                <div>
                  <label htmlFor="dian-pin" className={LABEL}>PIN del software</label>
                  <input id="dian-pin" type="password" required={!data.hasPin} value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} className={FIELD} autoComplete="new-password"
                    placeholder={data.hasPin ? "Guardado. Escribe otro para cambiarlo" : ""} />
                  <p className="text-xs text-gray-500 mt-1">El que escribiste al registrarlo. Se guarda cifrado.</p>
                </div>
              </div>
              <Button type="submit" disabled={saving} className={PRIMARY}>{saving ? "Guardando..." : "Guardar"}</Button>
            </form>
          </Step>
          <Step number={2} title="Certificado digital" done={Boolean(data.certificate && data.certificate.daysLeft >= 0)}>
            <CertificateStep current={data.certificate} onChanged={apply} />
          </Step>
          {sells && data.environment !== "PRODUCTION" && (
            <Step number={3} title="Set de pruebas" done={Boolean(data.testApprovedAt)}>
              {hasSoftware && data.certificate
                ? <TestsStep settings={data} onChanged={apply} />
                : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
            </Step>
          )}
          {sells && <Step number={4} title="Producción" done={data.environment === "PRODUCTION"}>
            {hasSoftware && data.certificate
              ? <ProductionStep settings={data} onChanged={apply} />
              : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
          </Step>}
          {hasDocuments && <Step number={5} title="Documento soporte (opcional)" done={data.support.environment === "PRODUCTION"}>
            {hasSoftware && data.certificate
              ? <ExtraStep scope="support" intro="Es para las compras a personas que no están obligadas a facturar. La DIAN lo habilita aparte: en el portal entra a Registro y habilitación → Documentos electrónicos → Documento soporte y registra el modo de operación «Software propio»." onGoTo={onGoTo} key={JSON.stringify(data.support.numbering) + data.support.softwareId} settings={data} onChanged={apply} save={save} />
              : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
          </Step>}
          {hasPos && <Step number={hasDocuments ? 6 : 5} title="Tiquete POS (opcional)" done={data.pos.environment === "PRODUCTION"}>
            {!hasSoftware || !data.certificate
              ? <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>
              : (
                <>
                  {!data.pos.makerReady && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Falta que el administrador de Bi360 registre los datos del fabricante del programa: la DIAN los pide en cada tiquete. Escríbenos por Soporte.</p>}
                  <ExtraStep scope="pos" intro="Es para que las ventas del punto de venta salgan como tiquete electrónico. La DIAN lo habilita aparte: en el portal entra a Registro y habilitación → Documentos electrónicos → Documento equivalente electrónico, escoge el tiquete POS y registra el modo de operación «Software propio»." onGoTo={onGoTo}
                    key={JSON.stringify(data.pos.numbering) + data.pos.softwareId} settings={data} onChanged={apply} save={save} />
                </>
              )}
          </Step>}
          {hasPurchases && <Step number={3 + (sells ? 2 : 0) + (hasDocuments ? 1 : 0) + (hasPos ? 1 : 0)} title="Avisos de facturas recibidas (opcional)" done={data.event.environment === "PRODUCTION"}>
            {hasSoftware && data.certificate
              ? <EventsStep key={data.event.softwareId} settings={data} onChanged={apply} save={save} />
              : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
          </Step>}
          {hasPayroll && <Step number={3 + (sells ? 2 : 0) + [hasDocuments, hasPos, hasPurchases].filter(Boolean).length} title="Nómina electrónica (opcional)" done={data.payroll.environment === "PRODUCTION"}>
            {hasSoftware && data.certificate
              ? <ExtraStep scope="payroll" intro="Para reportar cada mes lo que le pagas a tus empleados. La DIAN la habilita aparte: en el portal entra a Registro y habilitación → Documentos electrónicos → Nómina electrónica y registra el modo de operación «Software propio». Sirve el mismo certificado." onGoTo={onGoTo} key={data.payroll.softwareId} settings={data} onChanged={apply} save={save} />
              : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
          </Step>}
        </>
      )}

      {data.checklist.length > 0 && (
        <section className="border-t border-gray-100 pt-5">
          <h3 className="text-sm font-bold text-gray-900">{missing ? `Te ${missing === 1 ? "falta 1 cosa" : `faltan ${missing} cosas`}` : "Los datos están completos"}</h3>
          <ul className="mt-3 space-y-3">
            {data.checklist.map((c) => (
              <li key={c.label} className="flex items-start gap-2.5 text-sm">
                {c.ok ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" aria-label="Listo" /> : <Circle className="h-5 w-5 text-amber-500 shrink-0" aria-label="Falta" />}
                <div className="min-w-0 flex-1">
                  <p className="text-gray-900">{c.label}</p>
                  {!c.ok && c.hint && <p className="text-gray-600">{c.hint}</p>}
                </div>
                {!c.ok && c.tab && <button type="button" onClick={() => onGoTo(c.tab!)} className="font-semibold text-[hsl(209,79%,35%)] hover:underline shrink-0">Completar</button>}
                {!c.ok && c.href && <Link href={c.href} className="font-semibold text-[hsl(209,79%,35%)] hover:underline shrink-0">Completar</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
