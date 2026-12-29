"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { CheckCircle2, Circle, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DianStatus, type DianDoc } from "@/components/dian-status"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { api, apiJson } from "@/lib/api-client"

type Check = { label: string; ok: boolean; hint?: string | null; tab?: string; href?: string }
type Certificate = {
  owner: string; issuer: string; serial: string; nitMatches: boolean; validFrom: string; validTo: string; daysLeft: number; completeChain: boolean
}
type Settings = {
  mode: string; environment: string; softwareId: string | null; testSetId: string | null; hasPin: boolean
  certificate: Certificate | null; testApprovedAt: string | null; checklist: Check[]
}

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

const TESTS = [["INVOICE", "Facturas"], ["DEBIT_NOTE", "Notas débito"], ["CREDIT_NOTE", "Notas crédito"]] as const
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function TestsStep({ settings, onChanged }: { settings: Settings; onChanged: (s: Settings) => void }) {
  const [testSetId, setTestSetId] = useState(settings.testSetId ?? "")
  const [amounts, setAmounts] = useState<Record<string, string>>({ INVOICE: "8", DEBIT_NOTE: "1", CREDIT_NOTE: "1" })
  const [docs, setDocs] = useState<DianDoc[]>([])
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")

  useEffect(() => { apiJson("dian/tests").then((r) => setDocs(r.data)).catch(() => {}) }, [])
  const waiting = docs.filter((d) => d.status === "PENDING" && d.trackId).length
  const accepted = docs.filter((d) => d.status === "ACCEPTED").length
  const reload = async () => onChanged((await apiJson("electronic-invoicing/settings")).data)

  const consult = async (times: number) => {
    let list: DianDoc[] = []
    for (let i = 0; i < times; i++) {
      setProgress("Consultando la respuesta de la DIAN...")
      list = (await apiJson("dian/tests/refresh", { method: "POST" })).data
      setDocs(list)
      if (!list.some((d) => d.status === "PENDING" && d.trackId)) break
      if (i < times - 1) await pause(4000)
    }
  }
  const run = async (action: () => Promise<void>) => {
    setError("")
    try { await action(); await reload() }
    catch (err) { setError(errorText(err)); setDocs((await apiJson("dian/tests").catch(() => ({ data: docs }))).data) }
    finally { setProgress("") }
  }
  const start = (e: React.FormEvent) => {
    e.preventDefault()
    // Primero las facturas: las notas se apoyan en ellas.
    const queue = TESTS.flatMap(([kind]) => Array<string>(Number(amounts[kind]) || 0).fill(kind))
    if (!queue.length) return setError("Escribe cuántos documentos te pide la DIAN")
    run(async () => {
      if (testSetId.trim() !== settings.testSetId) await apiJson("electronic-invoicing/settings", { method: "PUT", body: JSON.stringify({ testSetId }) })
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
      {settings.testApprovedAt && <p className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900"><b>La DIAN aprobó tu set de pruebas.</b> Sigue con el paso 4.</p>}
      <form onSubmit={start} className="space-y-4">
        <div>
          <label htmlFor="dian-test" className={LABEL}>Identificador del set de pruebas</label>
          <input id="dian-test" required value={testSetId} onChange={(e) => setTestSetId(e.target.value)} className={FIELD} autoComplete="off" />
          <p className="text-xs text-gray-500 mt-1">Está en el portal de habilitación de la DIAN, en el detalle de tu software. Allí mismo dice cuántos documentos te piden.</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {TESTS.map(([kind, label]) => (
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
        <p className="text-xs text-gray-500">Son documentos inventados con la numeración de prueba de la DIAN: no son ventas ni quedan en tus facturas.</p>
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

function ProductionStep({ settings, onChanged }: { settings: Settings; onChanged: (s: Settings) => void }) {
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [skipped, setSkipped] = useState<string[]>([])
  const live = settings.environment === "PRODUCTION"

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
  const numbering = async () => {
    const data = await act("numbering", "dian/numbering", { method: "POST" })
    if (!data) return
    setSkipped(data.result.skipped)
    if (data.result.saved.length) toast.success(`Numeración lista: ${data.result.saved.join(", ")}`)
  }
  const production = () => {
    if (!settings.testApprovedAt && !window.confirm("Todavía no vemos aprobado el set de pruebas. ¿Tu software ya aparece habilitado y en producción en el portal de la DIAN?")) return
    act("environment", "dian/environment", { method: "PUT", body: JSON.stringify({ environment: "PRODUCTION" }) })
  }

  return (
    <>
      <p className="text-sm text-gray-700">En el portal de la DIAN: pasa el software a producción, solicita la numeración de facturación electrónica y asóciale el prefijo a este software. Luego tráela aquí con su clave técnica.</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" onClick={numbering} disabled={!!busy}>{busy === "numbering" ? "Consultando..." : "Traer numeración de la DIAN"}</Button>
        {!live && <Button type="button" onClick={production} disabled={!!busy} className={PRIMARY}>{busy === "environment" ? "Guardando..." : "Empezar a enviar facturas reales"}</Button>}
      </div>
      {skipped.length > 0 && <p className="text-sm text-amber-800">No se guardó: {skipped.join("; ")}.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {live && <p className="text-sm text-emerald-800"><b>Estás en producción.</b> Envía desde cada factura o todas juntas en <Link href="/envios-dian" className="font-semibold underline">Envíos a la DIAN</Link>.</p>}
    </>
  )
}

/** Cómo factura la empresa ante la DIAN y qué le falta para hacerlo. */
export function ElectronicSettings({ onGoTo }: { onGoTo: (tab: string) => void }) {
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
          {data.environment !== "PRODUCTION" && (
            <Step number={3} title="Set de pruebas" done={Boolean(data.testApprovedAt)}>
              {hasSoftware && data.certificate
                ? <TestsStep settings={data} onChanged={apply} />
                : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
            </Step>
          )}
          <Step number={4} title="Producción" done={data.environment === "PRODUCTION"}>
            {hasSoftware && data.certificate
              ? <ProductionStep settings={data} onChanged={apply} />
              : <p className="text-sm text-gray-500">Primero completa los pasos 1 y 2.</p>}
          </Step>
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
