import { FinancialStatement } from "@/components/financial-statement"

export default function CashFlowPage() {
  return <FinancialStatement report="cash-flow" file="estado_de_flujo_de_efectivo" title="Flujo de efectivo" about="Por qué subió o bajó el dinero en caja y bancos: parte de la utilidad y le suma o resta lo que cambió en el balance." />
}
