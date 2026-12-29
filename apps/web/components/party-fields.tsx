"use client"

import { useEffect, useId, useState } from "react"

export const DOCUMENT_TYPES = [
  ["31", "NIT"], ["13", "Cédula de ciudadanía"], ["22", "Cédula de extranjería"], ["41", "Pasaporte"],
  ["48", "Permiso por protección temporal (PPT)"], ["47", "Permiso especial de permanencia (PEP)"],
  ["42", "Documento extranjero"], ["50", "NIT de otro país"], ["12", "Tarjeta de identidad"],
  ["11", "Registro civil"], ["21", "Tarjeta de extranjería"], ["91", "NUIP"],
]
export const PERSON_TYPES = [["JURIDICA", "Persona jurídica (empresa)"], ["NATURAL", "Persona natural"]]
export const RESPONSIBILITIES = [
  ["R-99-PN", "No aplica / otros"], ["O-13", "Gran contribuyente"], ["O-15", "Autorretenedor"],
  ["O-23", "Agente de retención de IVA"], ["O-47", "Régimen simple de tributación"],
]

export const FIELD = "w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 focus:ring-2 focus:ring-[hsl(209,79%,35%)] outline-none disabled:bg-gray-50 disabled:text-gray-500"
export const LABEL = "block text-sm font-semibold text-gray-800 mb-1.5"

const INVALID = " border-red-400 bg-red-50"
const Star = () => <span className="text-red-600" aria-hidden> *</span>

// Lo mismo que revisa la API (src/lib/parties.js).
const CUSTOMER_REQUIRED: [string, string][] = [
  ["nit", "número de documento"], ["documentType", "tipo de documento"], ["personType", "tipo de persona"],
  ["address", "dirección"], ["municipalityCode", "municipio"], ["email", "correo"],
]
/** Lo que le falta a un cliente para poder enviarle una factura electrónica. */
export function missingCustomerData(customer: object) {
  const c = customer as Record<string, unknown>
  // «222222222222» es el consumidor final de la DIAN: no tiene más datos.
  if (/^2{10,12}$/.test(String(c.nit ?? "").split("-")[0].replace(/\D/g, ""))) return []
  return CUSTOMER_REQUIRED.filter(([key]) => !String(c[key] ?? "").trim()).map(([, label]) => label)
}

/** Cálculo de la DIAN; el servidor lo vuelve a verificar. */
export function verificationDigit(nit: string) {
  const digits = nit.split("-")[0].replace(/\D/g, "").split("").reverse()
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
  if (!digits.length || digits.length > weights.length) return ""
  const rest = digits.reduce((sum, d, i) => sum + Number(d) * weights[i], 0) % 11
  return String(rest > 1 ? 11 - rest : rest)
}

export function SelectField({ label, value, options, onChange, empty = "Elige una opción", hint, required, invalid }: {
  label: string; value: string; options: string[][]; onChange: (v: string) => void; empty?: string; hint?: string; required?: boolean; invalid?: boolean
}) {
  const id = useId()
  // Un valor escrito a mano antes de que esto fuera una lista no se pierde.
  const unknown = value && !options.some(([v]) => v === value)
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}{required && <Star />}</label>
      <select id={id} value={value} aria-required={required} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} className={FIELD + (invalid ? INVALID : "")}>
        <option value="">{empty}</option>
        {unknown && <option value={value}>{value}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
    </div>
  )
}

export type Place = { city: string; department: string; municipalityCode: string }

/** Departamento y municipio de la lista oficial del DANE. */
export function PlaceFields({ value, onChange, required, invalid }: { value: Place; onChange: (p: Place) => void; required?: boolean; invalid?: boolean }) {
  const [places, setPlaces] = useState<Record<string, [string, string][]> | null>(null)
  const [department, setDepartment] = useState("")
  const id = useId()

  useEffect(() => { import("@/lib/municipios").then((m) => setPlaces(m.MUNICIPIOS)) }, [])
  // Con el código guardado se sabe el departamento, aunque se haya escrito distinto.
  useEffect(() => {
    if (!places || !value.municipalityCode) return
    const found = Object.keys(places).find((d) => places[d].some(([code]) => code === value.municipalityCode))
    if (found) setDepartment(found)
  }, [places, value.municipalityCode])

  const pending = !value.municipalityCode && (value.city || value.department)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label htmlFor={`${id}-d`} className={LABEL}>Departamento{required && <Star />}</label>
        <select id={`${id}-d`} disabled={!places} value={department} className={FIELD}
          onChange={(e) => { setDepartment(e.target.value); if (value.municipalityCode) onChange({ city: "", department: e.target.value, municipalityCode: "" }) }}>
          <option value="">Elige el departamento</option>
          {places && Object.keys(places).map((d) => <option key={d}>{d}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-m`} className={LABEL}>Municipio{required && <Star />}</label>
        <select id={`${id}-m`} disabled={!department} value={value.municipalityCode} aria-required={required} aria-invalid={invalid} className={FIELD + (invalid ? INVALID : "")}
          onChange={(e) => {
            const city = places?.[department]?.find(([code]) => code === e.target.value)?.[1] ?? ""
            onChange({ city, department, municipalityCode: e.target.value })
          }}>
          <option value="">{department ? "Elige el municipio" : "Primero el departamento"}</option>
          {places?.[department]?.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      {pending && (
        <p className="sm:col-span-2 text-xs text-amber-700">
          Estaba escrito «{[value.city, value.department].filter(Boolean).join(", ")}». Elígelo de la lista para que quede con el código oficial.
        </p>
      )}
    </div>
  )
}

export type PartyExtra = Place & { documentType: string; personType: string; taxResponsibility: string }
export const emptyParty: PartyExtra = { documentType: "", personType: "", taxResponsibility: "", city: "", department: "", municipalityCode: "" }
export const partyFrom = (c: Partial<Record<keyof PartyExtra, string | null>>): PartyExtra =>
  Object.fromEntries(Object.keys(emptyParty).map((k) => [k, c[k as keyof PartyExtra] ?? ""])) as PartyExtra

/** Lo que la factura electrónica pide de un cliente o proveedor. */
export function PartyFields({ nit, value, onChange, missing = [], required }: {
  nit: string; value: PartyExtra; onChange: (v: PartyExtra) => void; missing?: string[]; required?: boolean
}) {
  const set = (patch: Partial<PartyExtra>) => onChange({ ...value, ...patch })
  return (
    <fieldset className="rounded-2xl border border-gray-200 p-4 space-y-4">
      <legend className="px-1.5 text-sm font-bold text-gray-900">Datos para factura electrónica</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SelectField label="Tipo de documento" required={required} invalid={missing.includes("tipo de documento")} value={value.documentType} options={DOCUMENT_TYPES}
          onChange={(documentType) => set({ documentType, personType: value.personType || (documentType === "31" ? "JURIDICA" : documentType ? "NATURAL" : "") })}
          hint={value.documentType === "31" && nit ? `Dígito de verificación: ${verificationDigit(nit) || "revisa el NIT"}` : undefined} />
        <SelectField label="Tipo de persona" required={required} invalid={missing.includes("tipo de persona")} value={value.personType} options={PERSON_TYPES} onChange={(personType) => set({ personType })} />
      </div>
      <SelectField label="Responsabilidad tributaria" value={value.taxResponsibility} options={RESPONSIBILITIES} onChange={(taxResponsibility) => set({ taxResponsibility })}
        hint="Está en el RUT. Si no aparece ninguna de la lista, elige «No aplica / otros»." />
      <PlaceFields value={value} onChange={set} required={required} invalid={missing.includes("municipio")} />
    </fieldset>
  )
}

/** Resumen para la ficha de solo lectura. */
export function partySummary(c: Partial<Record<keyof PartyExtra | "dv", string | null>>) {
  const name = (list: string[][], v?: string | null) => list.find(([code]) => code === v)?.[1]
  return [
    name(DOCUMENT_TYPES, c.documentType) && `${name(DOCUMENT_TYPES, c.documentType)}${c.dv ? ` (dígito ${c.dv})` : ""}`,
    name(PERSON_TYPES, c.personType),
    name(RESPONSIBILITIES, c.taxResponsibility),
    [c.city, c.department].filter(Boolean).join(", "),
  ].filter(Boolean).join(" · ")
}
