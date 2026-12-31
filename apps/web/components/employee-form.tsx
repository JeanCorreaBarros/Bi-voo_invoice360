"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import { Check, Field, Group, Two } from "@/components/payroll-parts"
import { DOCUMENT_TYPES, PlaceFields, SelectField } from "@/components/party-fields"
import { ErrorBox, Modal, ModalButtons } from "@/components/purchase-parts"
import { apiJson } from "@/lib/api-client"
import { today } from "@/lib/dates"
import { AREAS, CONTRACT_TYPES, EMPLOYEE_DOCUMENTS, FREQUENCIES, PENSION_REASONS, RISKS, SUGGESTIONS, errorText, type Contract, type Employee, type Options } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v))
const PERSON = ["documentType", "document", "firstName", "otherNames", "lastName", "secondLastName", "email", "phone", "address", "city", "department", "municipalityCode", "birthDate", "bankName", "bankAccountType", "bankAccount"] as const
const newPerson = (e?: Employee) => ({ ...Object.fromEntries(PERSON.map((k) => [k, str(e?.[k])])), documentType: e?.documentType ?? "13", bankAccountType: e?.bankAccountType ?? "AHORROS" }) as Record<(typeof PERSON)[number], string>
const newContract = (c: Contract | undefined, minWage: number) => ({
  type: c?.type ?? "INDEFINITE", position: str(c?.position), startDate: c?.startDay ?? today(), endDate: str(c?.endDay), salary: str(c?.salaries.at(-1)?.amount ?? minWage), frequency: c?.frequency ?? "BIWEEKLY", integral: c?.integral ?? false, weeklyHours: str(c?.weeklyHours),
  area: c?.area ?? "ADMIN", costCenterId: str(c?.costCenterId), eps: str(c?.eps), pensionFund: str(c?.pensionFund), pensionExempt: c?.pensionExempt ?? false, pensionReason: str(c?.pensionReason), workMunicipalityCode: str(c?.workMunicipalityCode), severanceFund: str(c?.severanceFund), familyFund: str(c?.familyFund), riskClass: str(c?.riskClass ?? 1), transportAid: c?.transportAid ?? true,
  withholdingPercent: str(c?.withholdingPercent), hasDependents: c?.hasDependents ?? false, housingInterest: str(c?.housingInterest || ""), prepaidHealth: str(c?.prepaidHealth || ""),
  openingDate: str(c?.openingDay), openingVacationDays: str(c?.openingVacationDays || ""), openingVacation: str(c?.openingVacation || ""), openingPrima: str(c?.openingPrima || ""), openingSeverance: str(c?.openingSeverance || ""), openingInterest: str(c?.openingInterest || ""),
})

/**
 * Datos de la persona, del contrato o los dos.
 * NEW: empleado nuevo · PERSON: sus datos · CONTRACT: corregir el contrato · RENEW: otro contrato.
 */
export function EmployeeForm({ mode, employee, contract, options, locked = false, onClose, onSaved }: {
  mode: "NEW" | "PERSON" | "CONTRACT" | "RENEW"; employee?: Employee; contract?: Contract; options: Options; locked?: boolean; onClose: () => void; onSaved: (id: number) => void
}) {
  const [p, setP] = useState(() => newPerson(employee))
  const [c, setC] = useState(() => (mode === "RENEW" && contract
    ? { ...newContract(contract, options.rules.minWage), startDate: today(), endDate: "", type: contract.type === "STUDY" ? "PRACTICE" : contract.type, salary: String(Math.max(contract.salary, options.rules.minWage)), openingDate: "", openingVacationDays: "", openingVacation: "", openingPrima: "", openingSeverance: "", openingInterest: "" }
    : newContract(contract, options.rules.minWage)))
  const [elsewhere, setElsewhere] = useState(Boolean(c.workMunicipalityCode))
  const [opening, setOpening] = useState(Boolean(c.openingDate))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const person = (patch: Partial<typeof p>) => setP((v) => ({ ...v, ...patch }))
  const set = (patch: Partial<typeof c>) => setC((v) => ({ ...v, ...patch }))
  const study = c.type === "STUDY"
  const apprentice = study || c.type === "PRACTICE"

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError("")
    const body = { ...c, workMunicipalityCode: elsewhere ? c.workMunicipalityCode : "", openingDate: opening ? c.openingDate : "" }
    try {
      const [path, method, data] = mode === "NEW" ? ["employees", "POST", { employee: p, contract: body }]
        : mode === "PERSON" ? [`employees/${employee!.id}`, "PUT", p]
          : mode === "CONTRACT" ? [`contracts/${contract!.id}`, "PUT", body] : [`employees/${employee!.id}/contracts`, "POST", body]
      const saved = await apiJson(`payroll/${path}`, { method: method as string, body: JSON.stringify(data) })
      toast.success(mode === "NEW" ? "Empleado creado" : "Cambios guardados")
      onSaved(saved.data.id)
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }

  const title = { NEW: "Nuevo empleado", PERSON: "Datos del empleado", CONTRACT: "Editar contrato", RENEW: "Nuevo contrato" }[mode]
  return (
    <Modal open wide title={title} busy={busy} onClose={onClose}
      footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="employee-form" busy={busy} onClose={onClose} label={mode === "NEW" ? "Crear empleado" : "Guardar"} /></>}>
      <form id="employee-form" onSubmit={submit} className="space-y-6">
        {(mode === "NEW" || mode === "PERSON") && <>
          <Group title="Datos personales">
            <Two>
              <SelectField label="Tipo de documento" required value={p.documentType} options={DOCUMENT_TYPES.filter(([code]) => EMPLOYEE_DOCUMENTS.includes(code))} onChange={(documentType) => person({ documentType })} />
              <Field label="Número de documento" required maxLength={20} value={p.document} onChange={(document) => person({ document })} />
              <Field label="Primer nombre" required maxLength={60} value={p.firstName} onChange={(firstName) => person({ firstName })} />
              <Field label="Otros nombres" maxLength={60} value={p.otherNames} onChange={(otherNames) => person({ otherNames })} />
              <Field label="Primer apellido" required maxLength={60} value={p.lastName} onChange={(lastName) => person({ lastName })} />
              <Field label="Segundo apellido" maxLength={60} value={p.secondLastName} onChange={(secondLastName) => person({ secondLastName })} />
              <Field label="Correo" type="email" maxLength={250} value={p.email} onChange={(email) => person({ email })} hint="Ahí le llega su desprendible." />
              <Field label="Celular" type="tel" maxLength={30} value={p.phone} onChange={(phone) => person({ phone })} />
              <Field label="Fecha de nacimiento" type="date" max={today()} value={p.birthDate} onChange={(birthDate) => person({ birthDate })} />
              <Field label="Dirección" maxLength={200} value={p.address} onChange={(address) => person({ address })} />
            </Two>
            <PlaceFields value={{ city: p.city, department: p.department, municipalityCode: p.municipalityCode }} onChange={person} />
          </Group>
          <Group title="Cuenta donde se le paga">
            <Two>
              <Field label="Banco" maxLength={80} list={SUGGESTIONS.bankName} value={p.bankName} onChange={(bankName) => person({ bankName })} />
              <SelectField label="Tipo de cuenta" value={p.bankAccountType} options={[["AHORROS", "Ahorros"], ["CORRIENTE", "Corriente"]]} onChange={(bankAccountType) => person({ bankAccountType })} />
              <Field label="Número de cuenta" inputMode="numeric" maxLength={30} value={p.bankAccount} onChange={(bankAccount) => person({ bankAccount })} />
            </Two>
          </Group>
        </>}

        {mode !== "PERSON" && <>
          <Group title="Contrato">
            {locked && <p className="text-sm text-gray-700 bg-blue-50 rounded-xl px-3 py-2">Ya tiene nóminas aprobadas: el ingreso y los saldos que traía no se pueden cambiar. El sueldo se cambia con «Cambiar sueldo».</p>}
            <Two>
              <SelectField label="Tipo de contrato" required value={c.type} options={CONTRACT_TYPES} onChange={(type) => type && set({ type })} />
              <Field label="Cargo" required maxLength={120} value={c.position} onChange={(position) => set({ position })} />
              <Field label="Fecha de ingreso" type="date" required disabled={locked} value={c.startDate} onChange={(startDate) => set({ startDate })} />
              {c.type !== "INDEFINITE" && <Field label="Va hasta" type="date" required={c.type !== "WORK"} min={c.startDate} value={c.endDate} onChange={(endDate) => set({ endDate })} hint={c.type === "WORK" ? "Si ya se sabe cuándo termina la obra." : undefined} />}
              {!locked && !(mode === "CONTRACT" && contract!.salaries.length > 1) && <Field label={study ? "Apoyo mensual" : "Sueldo mensual"} type="number" required value={c.salary} onChange={(salary) => set({ salary })} hint={study ? "Mínimo el 75 % del salario mínimo." : `Salario mínimo: ${pesos(options.rules.minWage)}`} />}
              <SelectField label="Se le paga" required value={c.frequency} options={FREQUENCIES} onChange={(frequency) => frequency && set({ frequency })} />
              <SelectField label="Área" required value={c.area} options={AREAS} onChange={(area) => area && set({ area })} hint="Define a qué gasto va en Contabilidad." />
              {options.costCenters.length > 0 && <SelectField label="Centro de costo" value={c.costCenterId} options={options.costCenters.map((o) => [o.id, o.name])} empty="Ninguno" onChange={(costCenterId) => set({ costCenterId })} />}
            </Two>
            {!apprentice && <Check label="Salario integral" checked={c.integral} disabled={locked} onChange={(integral) => set({ integral })} hint="Desde 13 salarios mínimos; ya incluye prestaciones y horas extras." />}
          </Group>
          <Group title="Afiliaciones">
            <Two>
              <Field label="EPS" maxLength={120} list={SUGGESTIONS.eps} value={c.eps} onChange={(eps) => set({ eps })} />
              {!study && !c.pensionExempt && <Field label="Fondo de pensiones" maxLength={120} list={SUGGESTIONS.pensionFund} value={c.pensionFund} onChange={(pensionFund) => set({ pensionFund })} />}
              {!study && !c.integral && <Field label="Fondo de cesantías" maxLength={120} list={SUGGESTIONS.severanceFund} value={c.severanceFund} onChange={(severanceFund) => set({ severanceFund })} />}
              {!study && <Field label="Caja de compensación" maxLength={120} list={SUGGESTIONS.familyFund} value={c.familyFund} onChange={(familyFund) => set({ familyFund })} />}
              <SelectField label="Riesgo de la ARL" required value={c.riskClass} options={RISKS} onChange={(riskClass) => riskClass && set({ riskClass })} hint="Los ejemplos son una guía: usa la clase que dice tu ARL." />
            </Two>
            {!study && <Check label="No cotiza pensión" checked={c.pensionExempt} onChange={(pensionExempt) => set({ pensionExempt })} hint="Por ejemplo, porque ya está pensionado." />}
            {!study && c.pensionExempt && <SelectField label="Por qué no cotiza" value={c.pensionReason} options={PENSION_REASONS} onChange={(pensionReason) => set({ pensionReason })} hint="La planilla de aportes lo pide." />}
            <Check label="Trabaja en un municipio distinto al de la empresa" checked={elsewhere} onChange={setElsewhere} />
            {elsewhere && <PlaceFields value={{ city: "", department: "", municipalityCode: c.workMunicipalityCode }} onChange={({ municipalityCode }) => set({ workMunicipalityCode: municipalityCode })} />}
          </Group>
          {mode !== "RENEW" && (
            <Group title="Lo que traía de antes">
              <Check label="Ya trabajaba aquí antes de usar Bi360" checked={opening} disabled={locked} onChange={setOpening} hint="Escribe desde cuándo le liquidas en Bi360 y lo que tenía acumulado." />
              {opening && (
                <Two>
                  <Field label="Se liquida en Bi360 desde" type="date" required disabled={locked} min={c.startDate} value={c.openingDate} onChange={(openingDate) => set({ openingDate })} />
                  <Field label="Días de vacaciones pendientes" type="number" min={-60} disabled={locked} value={c.openingVacationDays} onChange={(openingVacationDays) => set({ openingVacationDays })} hint="Días hábiles que tenía el día anterior." />
                  <Field label="Prima acumulada" type="number" disabled={locked} value={c.openingPrima} onChange={(openingPrima) => set({ openingPrima })} />
                  <Field label="Cesantías acumuladas" type="number" disabled={locked} value={c.openingSeverance} onChange={(openingSeverance) => set({ openingSeverance })} />
                  <Field label="Intereses acumulados" type="number" disabled={locked} value={c.openingInterest} onChange={(openingInterest) => set({ openingInterest })} />
                  <Field label="Vacaciones acumuladas" type="number" disabled={locked} value={c.openingVacation} onChange={(openingVacation) => set({ openingVacation })} />
                </Two>
              )}
              {opening && <p className="text-xs text-gray-600">Estos valores no crean comprobantes: los saldos contables van en Saldos Iniciales. Sirven para saber cuánto gasto falta reconocer.</p>}
            </Group>
          )}
          <details className="rounded-xl border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer text-sm font-bold text-gray-900">Medio tiempo, transporte y retención en la fuente</summary>
            <div className="space-y-4 pt-4">
              <Two>
                <Field label="Horas a la semana" type="number" max={48} value={c.weeklyHours} onChange={(weeklyHours) => set({ weeklyHours })} hint="Vacío: jornada completa." />
                <Field label="Porcentaje fijo de retención" type="number" max={39} value={c.withholdingPercent} onChange={(withholdingPercent) => set({ withholdingPercent })} hint="Solo si usas el procedimiento 2." />
                <Field label="Intereses de vivienda al mes" type="number" value={c.housingInterest} onChange={(housingInterest) => set({ housingInterest })} />
                <Field label="Medicina prepagada al mes" type="number" value={c.prepaidHealth} onChange={(prepaidHealth) => set({ prepaidHealth })} />
              </Two>
              <Check label="Recibe auxilio de transporte" checked={c.transportAid} onChange={(transportAid) => set({ transportAid })} hint="Solo se paga si gana hasta dos salarios mínimos. Quítalo si vive en el trabajo o la empresa lo transporta." />
              <Check label="Tiene dependientes" checked={c.hasDependents} onChange={(hasDependents) => set({ hasDependents })} hint="Baja la retención en la fuente." />
            </div>
          </details>
        </>}
      </form>
    </Modal>
  )
}
