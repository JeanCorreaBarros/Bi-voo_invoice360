import { FinancialStatement } from "@/components/financial-statement"

export default function EquityChangesPage() {
  return <FinancialStatement report="equity-changes" file="estado_de_cambios_en_el_patrimonio" title="Cambios en el patrimonio" about="Cómo pasó el patrimonio de su saldo inicial al final: aportes, utilidades, reservas y lo que se repartió." />
}
