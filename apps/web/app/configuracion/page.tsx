"use client"

import { useState, useEffect, useRef } from "react"
import toast from "react-hot-toast"
import { DashboardHeader } from "@/components/dashboard-header"
import { motion, AnimatePresence } from "framer-motion"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { useBranding } from "@/lib/branding-context"
import { useAuth } from "@/lib/auth-context"
import { useCan } from "@/lib/access"
import type { NavUser } from "@/lib/nav-access"
import { PosSettings } from "@/components/pos-settings"
import { ResolutionsSettings } from "@/components/resolutions-settings"
import { PaymentAccountsSettings } from "@/components/payment-accounts-settings"
import { ElectronicSettings } from "@/components/electronic-settings"
import { EmailSettings } from "@/components/email-settings"
import { FIELD, LABEL, PERSON_TYPES, PlaceFields, RESPONSIBILITIES, SelectField } from "@/components/party-fields"
import {
  SaveIcon,
  PlusIcon,
  Building2,
  UserCheck,
  Phone,
  MapPin,
  FileText,
  Landmark,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Upload,
  Camera,
  Palette,
  Bot,
  KeyRound,
  Search,
  Pencil,
  MessageCircle,
  Store,
  Mail,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"

function useIsMobile(breakpoint = 640) {
  const [isMobile, setIsMobile] = useState<boolean | null>(null)
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
    const handle = () => setIsMobile(mq.matches)
    handle()
    mq.addEventListener("change", handle)
    return () => mq.removeEventListener("change", handle)
  }, [breakpoint])
  return isMobile
}

type TabId = "info-general" | "legal" | "contacto" | "ubicacion" | "resoluciones" | "cuentas" | "correo" | "dian" | "pos" | "integracion-ia"

const MOBILE_TABS: { id: TabId; label: string; icon: React.ReactNode; short: string }[] = [
  { id: "info-general", icon: <Building2 size={18} />, label: "Información General", short: "Info" },
  { id: "legal",        icon: <UserCheck size={18} />, label: "Representante Legal",  short: "Legal" },
  { id: "contacto",     icon: <Phone size={18} />,     label: "Contacto",             short: "Contacto" },
  { id: "ubicacion",    icon: <MapPin size={18} />,    label: "Ubicación",            short: "Ubicación" },
  { id: "resoluciones", icon: <FileText size={18} />,  label: "Numeración",           short: "Numerac." },
  { id: "cuentas",      icon: <Landmark size={18} />,  label: "Cuentas de cobro",     short: "Cuentas" },
  { id: "correo",       icon: <Mail size={18} />,      label: "Correo",               short: "Correo" },
  { id: "dian",         icon: <ShieldCheck size={18} />, label: "Factura electrónica", short: "DIAN" },
  { id: "pos",          icon: <Store size={18} />,     label: "Punto de venta",       short: "POS" },
  { id: "integracion-ia", icon: <Bot size={18} />,     label: "Integración IA",       short: "IA" },
]

const AI_PROVIDERS = [
  { value: "", label: "Selecciona un proveedor..." },
  { value: "OPENAI", label: "OpenAI" },
  { value: "ANTHROPIC", label: "Anthropic (Claude)" },
  { value: "OTHER", label: "Otro" },
]

// Debe coincidir con DEFAULT_SYSTEM_PROMPT en apps/api/src/modules/aiChat/aiChat.service.js:
// es el prompt que el backend realmente usa cuando el usuario no definió uno propio.
const DEFAULT_SYSTEM_PROMPT =
  "Eres el asistente de IA de Bi360 by Bi-voo. Ayudas al usuario con preguntas de facturación y contabilidad de su empresa."

// Precios orientativos por millón de tokens (entrada / salida), julio-agosto 2026.
// Contrastar con la web del proveedor antes de decidir por costo.
type ModelOption = { value: string; label: string; badge?: string; priceIn: string; priceOut: string; description: string }

const MODEL_OPTIONS: Record<string, ModelOption[]> = {
  OPENAI: [
    { value: "gpt-5-nano", label: "GPT-5 Nano", badge: "más barato", priceIn: "0.05", priceOut: "0.40", description: "El más barato. Tareas simples y respuestas cortas." },
    { value: "gpt-5-mini", label: "GPT-5 Mini", priceIn: "0.25", priceOut: "2.00", description: "Buen equilibrio precio/calidad para uso general." },
    { value: "gpt-5", label: "GPT-5", priceIn: "1.25", priceOut: "10.00", description: "El más capaz de OpenAI. Tareas complejas." },
    { value: "gpt-4o", label: "GPT-4o", priceIn: "2.50", priceOut: "10.00", description: "Generación anterior. Úsalo solo si ya dependías de él." },
  ],
  ANTHROPIC: [
    { value: "claude-haiku-4-5", label: "Claude Haiku 4.5", badge: "más barato", priceIn: "1.00", priceOut: "5.00", description: "El más rápido y económico. Tareas simples." },
    { value: "claude-sonnet-5", label: "Claude Sonnet 5", priceIn: "3.00", priceOut: "15.00", description: "Buen equilibrio precio/calidad para uso general." },
    { value: "claude-opus-5", label: "Claude Opus 5", priceIn: "5.00", priceOut: "25.00", description: "El más capaz para tareas complejas y agentes." },
    { value: "claude-fable-5", label: "Claude Fable 5", priceIn: "10.00", priceOut: "50.00", description: "Máxima capacidad para el razonamiento más exigente." },
  ],
}

function ModelPicker({ provider, value, onChange }: { provider: string; value: string; onChange: (v: string) => void }) {
  const options = MODEL_OPTIONS[provider]
  if (!options) return null
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {options.map((opt) => {
          const selected = value === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`text-left rounded-xl border p-3 transition-colors ${
                selected ? "border-[hsl(209,79%,35%)] bg-[hsl(209,79%,35%,0.05)]" : "border-gray-200 bg-white hover:border-gray-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`h-3.5 w-3.5 rounded-full border-2 shrink-0 ${
                      selected ? "border-[hsl(209,79%,35%)] bg-[hsl(209,79%,35%)]" : "border-gray-300"
                    }`}
                  />
                  <span className="text-sm font-bold text-gray-800 truncate">{opt.label}</span>
                  {opt.badge && (
                    <span className="text-[10px] font-semibold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                      {opt.badge}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-gray-400 whitespace-nowrap shrink-0">${opt.priceIn} / ${opt.priceOut}</span>
              </div>
              <p className="text-xs text-gray-500 mt-1">{opt.description}</p>
            </button>
          )
        })}
      </div>
      <p className="text-[11px] text-gray-400">
        precio por millón de tokens (entrada / salida) · Precios orientativos (ago 2026) — contrasta con la web del proveedor antes de decidir por costo.
      </p>
    </div>
  )
}

// Catálogo estático de eventos de automatización con IA. El id se persiste
// en AIIntegrationSettings.enabledEvents; el catálogo en sí vive en código,
// no en BD. `defaultPrompt` es el prompt sugerido que se muestra/edita en la
// UI; se guarda como override en AIIntegrationSettings.eventPrompts solo si
// el usuario lo modifica. La causación (RULE_EVENTS) se ejecuta con reglas
// fijas (ver accountingHooks.js). Los demás activan un botón en su pantalla con
// useAiEvent. Los de NOT_BUILT no hacen nada todavía: no se muestran, y si una
// empresa los tenía activos su preferencia se conserva.
type AIEvent = { id: string; module: "facturacion" | "contabilidad" | "inventario" | "compras" | "tesoreria"; label: string; description: string; defaultPrompt: string }

const MODULE_LABELS: Record<AIEvent["module"], string> = {
  facturacion: "Facturación",
  contabilidad: "Contabilidad",
  inventario: "Inventario",
  compras: "Compras",
  tesoreria: "Tesorería",
}

// Reglas fijas: funcionan sin proveedor de IA y no usan instrucción.
const RULE_EVENTS = ["fact_causacion_automatica", "cont_causacion_compras", "cont_causacion_pagos"]
const NOT_BUILT = [
  "tesoreria_simulacion_financiera", "inv_sugerencia_reposicion", "inv_recomendacion_compras", "fact_validacion_cliente",
  "fact_sugerencia_precio", "fact_sugerencia_pago", "fact_recordatorios_cobro", "fact_prediccion_mora",
  "fact_ocr_documentos", "fact_deteccion_duplicados", "fact_deteccion_anomalias", "fact_conciliacion_pagos",
  "fact_alertas_vencimiento", "cont_validacion_asientos", "cont_sugerencia_centro_costo", "cont_explicacion_movimiento",
  "cont_deteccion_errores", "cont_conciliacion_bancaria", "cont_cierre_mensual", "cont_calculo_depreciacion",
  "cont_alertas_impuestos", "compras_comparacion_proveedores",
]
const ALL_AI_EVENTS: AIEvent[] = [
  // ── Facturación ──
  { id: "fact_causacion_automatica", module: "facturacion", label: "Causación automática al emitir factura", description: "Genera el comprobante contable automáticamente cuando se emite una factura de venta.", defaultPrompt: "Genera el comprobante contable de la factura de venta (débito cartera, crédito ventas e IVA) usando las cuentas configuradas en Configuración Contable." },
  { id: "fact_clasificacion_ingreso", module: "facturacion", label: "Clasificación automática de ingresos", description: "Sugiere la cuenta contable de ingreso según el producto o servicio facturado.", defaultPrompt: "Analiza la descripción del producto o servicio facturado y sugiere la cuenta contable de ingresos más adecuada del Plan de Cuentas." },
  { id: "fact_deteccion_duplicados", module: "facturacion", label: "Detección de facturas duplicadas", description: "Alerta si una factura parece repetida (mismo cliente, monto y fecha cercana).", defaultPrompt: "Revisa si existe una factura reciente con el mismo cliente, monto similar y fecha cercana, y alerta si parece un duplicado." },
  { id: "fact_validacion_cliente", module: "facturacion", label: "Validación de datos del cliente", description: "Revisa NIT y datos de contacto antes de emitir la factura.", defaultPrompt: "Verifica que el NIT tenga un dígito de verificación válido y que los datos de contacto del cliente estén completos antes de emitir la factura." },
  { id: "fact_sugerencia_pago", module: "facturacion", label: "Sugerencia de método de pago", description: "Recomienda el medio de pago según el historial del cliente.", defaultPrompt: "Con base en el historial de pagos del cliente, recomienda el medio de pago más probable o conveniente." },
  { id: "fact_alertas_vencimiento", module: "facturacion", label: "Alertas de vencimiento", description: "Avisa de facturas próximas a vencer o ya vencidas.", defaultPrompt: "Identifica facturas próximas a vencer (en los próximos 5 días) o ya vencidas y genera una alerta para el usuario." },
  { id: "fact_prediccion_mora", module: "facturacion", label: "Predicción de riesgo de mora", description: "Estima la probabilidad de que un cliente pague tarde.", defaultPrompt: "Estima, según el historial de pagos del cliente, la probabilidad de que la factura actual se pague con retraso." },
  { id: "fact_recordatorios_cobro", module: "facturacion", label: "Recordatorios de cobro automáticos", description: "Genera recordatorios para clientes con cartera pendiente.", defaultPrompt: "Redacta un recordatorio de cobro breve y cordial para clientes con cartera pendiente, incluyendo monto y fecha de vencimiento." },
  { id: "fact_ocr_documentos", module: "facturacion", label: "Lectura de documentos (OCR)", description: "Extrae datos desde documentos escaneados para prellenar facturas.", defaultPrompt: "Extrae del documento escaneado (NIT, fecha, ítems, valores) los datos necesarios para prellenar una factura o compra." },
  { id: "fact_sugerencia_precio", module: "facturacion", label: "Sugerencia de precios", description: "Recomienda precios según el histórico de ventas del producto.", defaultPrompt: "Sugiere un precio de venta competitivo para el producto según su histórico de ventas y margen actual." },
  { id: "fact_deteccion_anomalias", module: "facturacion", label: "Detección de montos anómalos", description: "Marca facturas con valores atípicos frente al histórico.", defaultPrompt: "Compara el monto de la factura contra el histórico del cliente/producto y señala si es un valor atípico." },
  { id: "fact_conciliacion_pagos", module: "facturacion", label: "Conciliación automática de pagos", description: "Cruza pagos recibidos con facturas pendientes.", defaultPrompt: "Cruza los pagos recibidos con las facturas pendientes del cliente y sugiere la aplicación más probable." },

  // ── Contabilidad ──
  { id: "cont_causacion_compras", module: "contabilidad", label: "Causación automática de compras", description: "Genera el comprobante contable al registrar una compra.", defaultPrompt: "Genera el comprobante contable de la compra (débito inventario e IVA descontable, crédito proveedores) usando las cuentas configuradas." },
  { id: "cont_causacion_pagos", module: "contabilidad", label: "Causación automática de pagos", description: "Genera el comprobante contable al registrar un pago.", defaultPrompt: "Genera el comprobante contable del pago (efectivo/banco contra cartera o cuentas por pagar según corresponda) usando las cuentas configuradas." },
  { id: "cont_clasificacion_gastos", module: "contabilidad", label: "Clasificación de gastos", description: "Sugiere si un gasto debe registrarse como activo fijo o gasto del período.", defaultPrompt: "Analiza la descripción del gasto y determina si debe registrarse como activo fijo (si es un bien duradero) o como gasto del período." },
  { id: "cont_sugerencia_cuenta", module: "contabilidad", label: "Sugerencia de cuenta contable", description: "Recomienda la cuenta del PUC según la descripción del movimiento.", defaultPrompt: "Con base en la descripción del movimiento, sugiere la cuenta del PUC más adecuada para registrarlo." },
  { id: "cont_validacion_asientos", module: "contabilidad", label: "Validación de asientos", description: "Revisa que los comprobantes estén correctamente cuadrados y clasificados.", defaultPrompt: "Revisa que el comprobante esté cuadrado (débitos = créditos) y que las cuentas usadas correspondan a su naturaleza." },
  { id: "cont_deteccion_errores", module: "contabilidad", label: "Detección de asientos inusuales", description: "Marca comprobantes con patrones fuera de lo normal.", defaultPrompt: "Compara el comprobante contra patrones históricos y señala si tiene una estructura o monto inusual." },
  { id: "cont_conciliacion_bancaria", module: "contabilidad", label: "Conciliación bancaria automática", description: "Cruza movimientos bancarios con comprobantes contables.", defaultPrompt: "Cruza los movimientos del extracto bancario con los comprobantes contables registrados y sugiere las coincidencias." },
  { id: "cont_cierre_mensual", module: "contabilidad", label: "Asistente de cierre mensual", description: "Identifica pendientes antes de cerrar el mes (ajustes, provisiones).", defaultPrompt: "Antes de cerrar el mes, lista los pendientes: ajustes, provisiones, conciliaciones o comprobantes sin cuadrar." },
  { id: "cont_calculo_depreciacion", module: "contabilidad", label: "Cálculo de depreciación", description: "Sugiere y registra la depreciación periódica de activos fijos.", defaultPrompt: "Calcula la depreciación del período para cada activo fijo según su vida útil y método, y prepara el asiento correspondiente." },
  { id: "cont_explicacion_reportes", module: "contabilidad", label: "Explicación de reportes en lenguaje natural", description: "Resume y explica el Balance de Prueba u otros reportes.", defaultPrompt: "Resume en lenguaje sencillo las cifras principales del reporte (Balance de Prueba, Balance General o Estado de Resultados) y explica las variaciones más relevantes." },
  { id: "cont_alertas_impuestos", module: "contabilidad", label: "Alertas de vencimiento de impuestos", description: "Avisa de fechas límite de IVA, retención e ICA.", defaultPrompt: "Revisa las fechas límite de IVA, retención en la fuente e ICA según el calendario tributario y avisa con anticipación." },
  { id: "cont_analisis_financiero", module: "contabilidad", label: "Análisis financiero automático", description: "Explica variaciones en utilidad, cartera o márgenes.", defaultPrompt: "Explica en lenguaje natural las variaciones en utilidad, cartera o márgenes comparando el período actual con el anterior." },
  { id: "cont_proyeccion_flujo_caja", module: "contabilidad", label: "Proyección de flujo de caja", description: "Estima ingresos y egresos futuros según el histórico.", defaultPrompt: "Con base en el histórico de ingresos y egresos, proyecta el flujo de caja de los próximos meses." },
  { id: "cont_sugerencia_centro_costo", module: "contabilidad", label: "Sugerencia de centro de costo", description: "Recomienda el centro de costo según el tipo de gasto.", defaultPrompt: "Según el tipo y descripción del gasto, sugiere el centro de costo al que debería asignarse." },
  { id: "cont_deteccion_fraude", module: "contabilidad", label: "Detección de fraude", description: "Señala patrones de comprobantes que podrían indicar fraude o manipulación.", defaultPrompt: "Revisa los comprobantes recientes y señala patrones sospechosos (montos redondos repetidos, mismo usuario y cuenta en horarios inusuales, reversos seguidos de reingresos, etc.) que ameriten revisión manual. No acuses, solo señala qué revisar y por qué." },
  { id: "cont_explicacion_movimiento", module: "contabilidad", label: "Explicación de cada movimiento", description: "Explica en lenguaje sencillo qué significa un comprobante o movimiento específico.", defaultPrompt: "Explica en lenguaje sencillo, para alguien sin formación contable, qué significa este movimiento/comprobante y por qué se registró así." },
  { id: "cont_busqueda_natural", module: "contabilidad", label: "Búsqueda en lenguaje natural", description: "Responde preguntas sobre tus datos contables en español simple.", defaultPrompt: "Responde la pregunta del usuario usando únicamente los datos contables que te compartí como contexto. Si no hay suficiente información, dilo explícitamente en vez de inventar cifras." },

  { id: "fact_sugerencia_descuento", module: "facturacion", label: "Sugerencia de descuentos", description: "Recomienda si conviene ofrecer un descuento según el cliente y el monto.", defaultPrompt: "Según el historial del cliente y el monto de la factura, sugiere si aplicar un descuento y de cuánto, justificando brevemente." },
  { id: "fact_validacion_factura", module: "facturacion", label: "Validación completa antes de emitir", description: "Revisa ítems, totales, impuestos y datos del cliente antes de emitir la factura.", defaultPrompt: "Revisa la factura completa (ítems, cantidades, precios, impuestos, totales y datos del cliente) y señala cualquier inconsistencia antes de emitirla." },

  { id: "compras_comparacion_proveedores", module: "compras", label: "Comparación de proveedores", description: "Compara precios y condiciones entre proveedores para un mismo producto.", defaultPrompt: "Compara los proveedores disponibles para este producto según precio histórico y condiciones, y resume las diferencias." },
  { id: "compras_recomendacion_proveedor", module: "compras", label: "Recomendación del mejor proveedor", description: "Recomienda a qué proveedor comprarle según historial de precio y cumplimiento.", defaultPrompt: "Con base en el historial de compras (precio, frecuencia, cumplimiento), recomienda el mejor proveedor para esta compra." },
  { id: "compras_analisis_precios", module: "compras", label: "Análisis de precios históricos", description: "Explica cómo ha variado el precio de compra de un producto en el tiempo.", defaultPrompt: "Analiza el histórico de precios de compra de este producto y explica la tendencia (subiendo, bajando, estable) y si el precio actual es razonable." },
  { id: "compras_prediccion_compras", module: "compras", label: "Predicción de compras futuras", description: "Estima qué y cuánto habrá que comprar próximamente según el consumo.", defaultPrompt: "Según el consumo/ventas recientes y el stock actual, estima qué productos habrá que comprar en las próximas semanas y en qué cantidad aproximada." },

  { id: "tesoreria_prediccion_liquidez", module: "tesoreria", label: "Predicción de liquidez", description: "Estima si habrá suficiente efectivo disponible en los próximos días/semanas.", defaultPrompt: "Con base en el flujo de caja histórico, cartera por cobrar y cuentas por pagar, estima la liquidez esperada en las próximas semanas." },
  { id: "tesoreria_alertas_deficit", module: "tesoreria", label: "Alertas de déficit de caja", description: "Avisa si se proyecta quedarse corto de efectivo.", defaultPrompt: "Revisa los compromisos de pago próximos contra el saldo e ingresos esperados, y alerta si hay riesgo de déficit de caja, indicando cuándo y de cuánto." },
  { id: "tesoreria_proyeccion_impuestos", module: "tesoreria", label: "Proyección de impuestos a pagar", description: "Estima el monto aproximado de impuestos que habrá que pagar próximamente.", defaultPrompt: "Con base en las ventas, compras e IVA del período, estima aproximadamente cuánto habrá que pagar de impuestos en el próximo vencimiento." },
  { id: "tesoreria_simulacion_financiera", module: "tesoreria", label: "Simulación financiera", description: "Simula el impacto de una decisión (nuevo gasto, crédito, inversión) en la caja.", defaultPrompt: "Simula el impacto en el flujo de caja de la situación planteada por el usuario, con supuestos razonables y explicando el resultado en lenguaje simple." },

  { id: "inv_recomendacion_compras", module: "inventario", label: "Recomendación de compras de inventario", description: "Sugiere qué productos comprar pronto según ventas y stock actual.", defaultPrompt: "Según las ventas recientes, el stock actual y los mínimos configurados, recomienda qué productos comprar pronto y una cantidad razonable." },

  { id: "inv_analisis_inventario", module: "inventario", label: "Análisis de inventario automático", description: "Explica el estado del inventario: valor, rotación, agotados y sobrestock.", defaultPrompt: "Analiza el estado del inventario (valor total, productos agotados, próximos a agotarse, sobrestock y rotación) y explica en lenguaje sencillo qué necesita atención y por qué." },
  { id: "inv_sugerencia_reposicion", module: "inventario", label: "Sugerencia de reposición de stock", description: "Recomienda qué productos reabastecer y en qué cantidad según su rotación.", defaultPrompt: "Con base en el stock actual, el mínimo configurado y las ventas recientes, sugiere qué productos reabastecer primero y una cantidad razonable de reposición." },

  { id: "cont_borrador_declaracion_renta", module: "contabilidad", label: "Borrador de Declaración de Renta (IA)", description: "Redacta un borrador orientativo de la declaración de renta a partir de las cifras contables del año.", defaultPrompt: "Eres un asistente contable. A partir de las cifras contables anuales entregadas, redacta un BORRADOR ORIENTATIVO de declaración de renta para una pyme colombiana: resume ingresos brutos, costos y gastos deducibles, renta líquida gravable estimada y el impuesto estimado con la tarifa indicada. Explica claramente los supuestos y simplificaciones usadas. Deja explícito en la respuesta que este borrador NO es una declaración oficial, que no incluye la conciliación fiscal completa (diferencias entre renta contable y fiscal, rentas exentas, descuentos tributarios, etc.) y que debe ser revisado y ajustado por un contador o revisor fiscal antes de presentarse ante la DIAN." },
]
const AI_EVENTS = ALL_AI_EVENTS.filter((ev) => !NOT_BUILT.includes(ev.id))

const SELLS = [
  ["BOTH", "Productos y servicios", "Ves todo el programa."],
  ["PRODUCTS", "Solo productos", "Todo, sin la opción de servicios."],
  ["SERVICES", "Solo servicios", "Sin inventario ni remisiones."],
]

export default function ConfiguracionPage() {
  const { refresh: refreshBranding } = useBranding()
  const { user, updateUser } = useAuth()
  // La cuenta de plataforma no pertenece a ninguna empresa: todo lo que sale
  // de la BD del tenant (resoluciones, IA) le está vedado.
  const isTenantUser = Boolean(user?.companyId)
  const can = useCan()
  const modules = (user as NavUser | null)?.modules
  // Cada pestaña pide su propio permiso: quien configura el POS no tiene por
  // qué ver los datos de la empresa.
  const tabs = MOBILE_TABS.filter(({ id }) => {
    if (id === "pos") return isTenantUser && can("pos.manage") && (!modules || modules.includes("pos"))
    if (id === "resoluciones") return isTenantUser && can("resolution.manage")
    if (id === "dian") return isTenantUser && can("company.manage") && (!modules || ["invoicing", "pos", "purchases", "payroll"].some((m) => modules.includes(m)))
    if (id === "correo") return isTenantUser && can("company.manage") && (!modules || ["invoicing", "purchases", "payroll"].some((m) => modules.includes(m)))
    if (id === "cuentas") return isTenantUser && can("company.manage") && (!modules || modules.includes("invoicing"))
    if (id === "integracion-ia") return can("accounting.settings.manage")
    return can("company.manage")
  })
  const [chosenTab, setActiveTab] = useState<TabId>("info-general")
  const activeTab = tabs.some((t) => t.id === chosenTab) ? chosenTab : tabs[0]?.id ?? "info-general"

  // Enlaces directos desde otras pantallas: /configuracion#pos
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (MOBILE_TABS.some((t) => t.id === id)) setActiveTab(id as TabId)
  }, [])

  const [empresaData, setEmpresaData] = useState({
    businessName: "", tradeName: "", nit: "", dv: "",
    legalRepresentative: "", legalRepId: "", taxRegime: "",
    taxResponsibility: "", email: "", phone: "", address: "",
    city: "", department: "", primaryColor: "#1D4ED8",
    personType: "", ciiu: "", municipalityCode: "", postalCode: "", sells: "BOTH",
  })
  const [invoiceFooter, setInvoiceFooter] = useState("")
  const [empresaId, setEmpresaId] = useState<string | null>(null)
  // Solo para la cuenta de plataforma: lista de empresas y cuál está editando.
  const [companies, setCompanies] = useState<any[]>([])
  const [selectedCompanyId, setSelectedCompanyId] = useState("")
  const [logo, setLogo] = useState<string | null>(null)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [isSavingCompany, setIsSavingCompany] = useState(false)
  const [isLoadingCompany, setIsLoadingCompany] = useState(true)
  const [isUploadingLogo, setIsUploadingLogo] = useState(false)

  const [aiSettings, setAiSettings] = useState({
    provider: "", model: "", temperature: 0.7, active: false, hasApiKey: false,
    enabledEvents: [] as string[],
    systemPrompt: "", eventPrompts: {} as Record<string, string>, chatEnabled: false,
  })
  const [aiApiKeyInput, setAiApiKeyInput] = useState("")
  const [isLoadingAI, setIsLoadingAI] = useState(false)
  const [isSavingAI, setIsSavingAI] = useState(false)
  const [savingEventId, setSavingEventId] = useState<string | null>(null)
  const [eventSearch, setEventSearch] = useState("")

  const [isEditingSystemPrompt, setIsEditingSystemPrompt] = useState(false)
  const [systemPromptDraft, setSystemPromptDraft] = useState("")
  const [isSavingSystemPrompt, setIsSavingSystemPrompt] = useState(false)

  const [editingEvent, setEditingEvent] = useState<AIEvent | null>(null)
  const [eventPromptDraft, setEventPromptDraft] = useState("")
  const [isSavingEventPrompt, setIsSavingEventPrompt] = useState(false)

  const [isSavingChatToggle, setIsSavingChatToggle] = useState(false)

  const logoInputRef = useRef<HTMLInputElement>(null)
  const isMobile = useIsMobile()

  const getLogoUrl = (p: string | null): string | null => {
    if (!p) return null
    if (p.startsWith("http")) return p
    const base = (process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/").replace("/api/", "")
    return `${base}${p}`
  }

  // Vuelca los datos de una empresa en el formulario.
  const aplicarEmpresa = (c: any) => {
    setEmpresaId(c.id || null)
    // Un tenant recibe el perfil combinado (campo `logo`); la master
    // recibe la fila de plataforma, donde se llama `logoUrl`.
    setLogo(getLogoUrl(c.logo ?? c.logoUrl) || null)
    setLogoFile(null)
    setLogoPreview(null)
    setEmpresaData({
      businessName: c.businessName || "", tradeName: c.tradeName || "",
      nit: c.nit || "", dv: c.dv || "",
      legalRepresentative: c.legalRepresentative || "", legalRepId: c.legalRepId || "",
      taxRegime: c.taxRegime || "", taxResponsibility: c.taxResponsibility || "",
      email: c.email || "", phone: c.phone || "",
      address: c.address || "", city: c.city || "",
      department: c.department || "", primaryColor: c.primaryColor || "#1D4ED8",
      personType: c.personType || "", ciiu: c.ciiu || "",
      municipalityCode: c.municipalityCode || "", postalCode: c.postalCode || "", sells: c.sells || "BOTH",
    })
    setInvoiceFooter(c.invoiceFooter || "")
  }

  // La master elige a qué empresa le está tocando la configuración. Antes se
  // cargaba data[0] —la última creada— sin decirlo, así que un logo subido
  // desde aquí acababa en una empresa que nadie había seleccionado.
  const seleccionarEmpresa = async (id: string) => {
    setSelectedCompanyId(id)
    if (!id) { setEmpresaId(null); setLogo(null); return }

    try {
      setIsLoadingCompany(true)
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}companies/${id}`, {
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
      })
      if (!res.ok) { toast.error("No se pudo cargar la empresa"); return }
      const { data } = await res.json()
      aplicarEmpresa(data)
    } catch { toast.error("No se pudo cargar la empresa") }
    finally { setIsLoadingCompany(false) }
  }

  useEffect(() => {
    const load = async () => {
      try {
        setIsLoadingCompany(true)
        const token = sessionStorage.getItem("token")
        const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
        const res = await fetch(`${apiBase}companies`, {
          headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        })
        if (res.ok) {
          const result = await res.json()
          const lista = result.ok ? (result.data ?? []) : []

          if (isTenantUser) {
            // Un tenant solo recibe la suya: no hay nada que elegir.
            if (lista.length > 0) aplicarEmpresa(lista[0])
          } else {
            setCompanies(lista)
          }
        }
      } catch (e) { console.error(e) }
      finally { setIsLoadingCompany(false) }
    }
    load()

    // Resoluciones y ajustes de IA viven en la BD de la empresa: la cuenta de
    // plataforma no tiene ninguna y la API le responde 403. Pedirlos igual
    // solo producía dos toasts de error en cada carga.
    if (isTenantUser) {
      if (can("accounting.settings.manage")) cargarAISettings()
    }
  }, [isTenantUser])

  const cargarAISettings = async () => {
    try {
      setIsLoadingAI(true)
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai`, {
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
      })
      if (res.ok) {
        const result = await res.json()
        if (result.ok && result.data) {
          setAiSettings({
            provider: result.data.provider || "",
            model: result.data.model || "",
            temperature: result.data.temperature ?? 0.7,
            active: result.data.active || false,
            hasApiKey: result.data.hasApiKey || false,
            enabledEvents: result.data.enabledEvents || [],
            systemPrompt: result.data.systemPrompt || "",
            eventPrompts: result.data.eventPrompts || {},
            chatEnabled: result.data.chatEnabled || false,
          })
        }
      }
    } catch (e) { console.error(e) }
    finally { setIsLoadingAI(false) }
  }

  const guardarAISettings = async () => {
    try {
      setIsSavingAI(true)
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai`, {
        method: "PUT",
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: aiSettings.provider || undefined,
          model: aiSettings.model || undefined,
          temperature: aiSettings.temperature,
          apiKey: aiApiKeyInput || undefined,
        }),
      })
      if (!res.ok) throw new Error("Error al guardar la integración de IA")
      const result = await res.json()
      if (result.ok && result.data) {
        setAiSettings({
          provider: result.data.provider || "",
          model: result.data.model || "",
          temperature: result.data.temperature ?? 0.7,
          active: result.data.active || false,
          hasApiKey: result.data.hasApiKey || false,
          enabledEvents: result.data.enabledEvents || [],
          systemPrompt: result.data.systemPrompt || "",
          eventPrompts: result.data.eventPrompts || {},
          chatEnabled: result.data.chatEnabled || false,
        })
      }
      setAiApiKeyInput("")
      toast.success("Integración de IA guardada correctamente")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error al guardar") }
    finally { setIsSavingAI(false) }
  }

  const iniciarEdicionSystemPrompt = () => {
    setSystemPromptDraft(aiSettings.systemPrompt || DEFAULT_SYSTEM_PROMPT)
    setIsEditingSystemPrompt(true)
  }

  const guardarSystemPrompt = async () => {
    try {
      setIsSavingSystemPrompt(true)
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai`, {
        method: "PUT",
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt: systemPromptDraft }),
      })
      if (!res.ok) throw new Error("Error al guardar el prompt de sistema")
      const result = await res.json()
      if (result.ok && result.data) {
        setAiSettings((prev) => ({ ...prev, systemPrompt: result.data.systemPrompt || "" }))
      }
      setIsEditingSystemPrompt(false)
      toast.success("Instrucciones guardadas")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error al guardar") }
    finally { setIsSavingSystemPrompt(false) }
  }

  const toggleChatEnabled = async (enabled: boolean) => {
    setAiSettings((prev) => ({ ...prev, chatEnabled: enabled }))
    setIsSavingChatToggle(true)
    try {
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai`, {
        method: "PUT",
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        body: JSON.stringify({ chatEnabled: enabled }),
      })
      if (!res.ok) throw new Error("Error al actualizar el chat")
    } catch (e) {
      setAiSettings((prev) => ({ ...prev, chatEnabled: !enabled }))
      toast.error(e instanceof Error ? e.message : "Error al actualizar el chat")
    } finally {
      setIsSavingChatToggle(false)
    }
  }

  const abrirEditorPromptEvento = (ev: AIEvent) => {
    setEditingEvent(ev)
    setEventPromptDraft(aiSettings.eventPrompts[ev.id] || ev.defaultPrompt)
  }

  const guardarPromptEvento = async () => {
    if (!editingEvent) return
    try {
      setIsSavingEventPrompt(true)
      const next = { ...aiSettings.eventPrompts, [editingEvent.id]: eventPromptDraft }
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai/event-prompts`, {
        method: "PUT",
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        body: JSON.stringify({ eventPrompts: next }),
      })
      if (!res.ok) throw new Error("Error al guardar el prompt del evento")
      const result = await res.json()
      if (result.ok && result.data) {
        setAiSettings((prev) => ({ ...prev, eventPrompts: result.data.eventPrompts || {} }))
      }
      setEditingEvent(null)
      toast.success("Instrucción guardada")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error al guardar") }
    finally { setIsSavingEventPrompt(false) }
  }

  const matchesEventSearch = (ev: AIEvent) => {
    const q = eventSearch.trim().toLowerCase()
    if (!q) return true
    return ev.label.toLowerCase().includes(q) || ev.description.toLowerCase().includes(q)
  }

  const toggleAIEvent = async (eventId: string, enabled: boolean) => {
    const next = enabled
      ? [...aiSettings.enabledEvents, eventId]
      : aiSettings.enabledEvents.filter((id) => id !== eventId)

    setAiSettings({ ...aiSettings, enabledEvents: next })
    setSavingEventId(eventId)
    try {
      const token = sessionStorage.getItem("token")
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}settings/ai/events`, {
        method: "PUT",
        headers: { Authorization: token ? `Bearer ${token}` : "", "Content-Type": "application/json" },
        body: JSON.stringify({ enabledEvents: next }),
      })
      if (!res.ok) throw new Error("Error al actualizar el evento")
    } catch (e) {
      // revertir si falla
      setAiSettings((prev) => ({
        ...prev,
        enabledEvents: enabled
          ? prev.enabledEvents.filter((id) => id !== eventId)
          : [...prev.enabledEvents, eventId],
      }))
      toast.error(e instanceof Error ? e.message : "Error al actualizar el evento")
    } finally {
      setSavingEventId(null)
    }
  }

  const handleLogoSelect = (file: File) => {
    setLogoFile(file)
    const reader = new FileReader()
    reader.onload = (e) => setLogoPreview(e.target?.result as string)
    reader.readAsDataURL(file)
  }

  const subirLogo = async () => {
    if (!logoFile || !empresaId) {
      toast.error(!logoFile ? "Selecciona un archivo primero" : "Guarda la empresa primero")
      return
    }
    try {
      setIsUploadingLogo(true)
      const token = sessionStorage.getItem("token")
      const fd = new FormData(); fd.append("logo", logoFile)
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(`${apiBase}companies/${empresaId}/logo`, {
        method: "PATCH", headers: { Authorization: `Bearer ${token}` }, body: fd,
      })
      if (!res.ok) throw new Error("Error al subir el logo")
      const result = await res.json()
      // El backend manda `logo`; `logoUrl` es el nombre del campo en platform.
      setLogo(getLogoUrl(result.data?.logo ?? result.data?.logoUrl) || null)
      setLogoFile(null); setLogoPreview(null)
      // Navbar, sidebar y pestaña leen del contexto de marca: sin esto habría
      // que recargar la página para ver el logo nuevo.
      refreshBranding()
      toast.success("Logo subido correctamente")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error al subir el logo") }
    finally { setIsUploadingLogo(false) }
  }

  const cancelarLogoSelect = () => { setLogoFile(null); setLogoPreview(null) }

  const guardarDatosEmpresa = async () => {
    try {
      setIsSavingCompany(true)
      const token = sessionStorage.getItem("token")
      if (!token) { toast.error("Token no encontrado"); return }
      const isUpdate = empresaId !== null
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
      const res = await fetch(isUpdate ? `${apiBase}companies/${empresaId}` : `${apiBase}companies`, {
        method: isUpdate ? "PUT" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(empresaData),
      })
      if (!res.ok) throw new Error(isUpdate ? "Error al actualizar" : "Error al guardar")
      // La razón social puede haber cambiado y es lo que sale en la pestaña.
      refreshBranding()
      // El menú se acomoda de una vez, sin volver a entrar.
      if (isTenantUser) updateUser({ sells: empresaData.sells })
      toast.success(isUpdate ? "Datos de empresa actualizados correctamente" : "Datos de empresa guardados correctamente")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error desconocido") }
    finally { setIsSavingCompany(false) }
  }

  // Lo que comparten la vista de escritorio y la de celular.
  const patch = (fields: Partial<typeof empresaData>) => setEmpresaData((d) => ({ ...d, ...fields }))
  const sellsField = (
    <fieldset>
      <legend className={LABEL}>¿Qué vende tu empresa?</legend>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {SELLS.map(([value, label, hint]) => (
          <label key={value} className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${empresaData.sells === value ? "border-[hsl(209,79%,27%)] bg-blue-50" : "border-gray-200 bg-white hover:bg-gray-50"}`}>
            <input type="radio" name="sells" value={value} checked={empresaData.sells === value} onChange={() => patch({ sells: value })} className="mt-1 h-4 w-4" />
            <span className="text-sm font-semibold text-gray-900">{label}<span className="block text-xs font-normal text-gray-600">{hint}</span></span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-500 mt-1.5">Solo cambia lo que ves en el menú: no borra nada y lo puedes volver a cambiar.</p>
    </fieldset>
  )
  const fiscalFields = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <SelectField label="Tipo de persona" value={empresaData.personType} options={PERSON_TYPES} onChange={(personType) => patch({ personType })} />
      <SelectField label="Responsabilidad tributaria" value={empresaData.taxResponsibility} options={RESPONSIBILITIES} onChange={(taxResponsibility) => patch({ taxResponsibility })} />
      <div>
        <label htmlFor="ciiu" className={LABEL}>Actividad económica (código CIIU)</label>
        <input id="ciiu" inputMode="numeric" maxLength={20} placeholder="4752" value={empresaData.ciiu} onChange={(e) => patch({ ciiu: e.target.value })} className={FIELD} />
      </div>
    </div>
  )
  const placeFields = (
    <>
      <PlaceFields value={empresaData} onChange={patch} />
      <div>
        <label htmlFor="postal-code" className={LABEL}>Código postal</label>
        <input id="postal-code" inputMode="numeric" maxLength={10} value={empresaData.postalCode} onChange={(e) => patch({ postalCode: e.target.value })} className={FIELD} />
      </div>
    </>
  )
  const billingPanel = (id: TabId) =>
    id === "resoluciones" ? <ResolutionsSettings />
    : id === "dian" ? <ElectronicSettings onGoTo={(tab) => setActiveTab(tab as TabId)} />
    : id === "correo" ? <EmailSettings />
    : id === "cuentas" ? (
      <PaymentAccountsSettings
        companyId={empresaId} companyName={empresaData.businessName}
        companyDocument={empresaData.nit ? `NIT ${empresaData.nit}${empresaData.dv ? `-${empresaData.dv}` : ""}` : ""}
        footer={invoiceFooter} onFooterSaved={setInvoiceFooter}
      />
    ) : null

  // Animaciones desktop
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
  }
  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: { y: 0, opacity: 1, transition: { type: "spring" as const, stiffness: 100 } },
  }

  const eventPromptDialog = (
    <Dialog open={!!editingEvent} onOpenChange={(open) => { if (!open) setEditingEvent(null) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editingEvent?.label}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-gray-500">{editingEvent?.description}</p>
        <Textarea
          rows={6}
          placeholder="Instrucción que usará la IA..."
          value={eventPromptDraft}
          onChange={(e) => setEventPromptDraft(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" disabled={isSavingEventPrompt} onClick={() => setEditingEvent(null)}>
            Cancelar
          </Button>
          <Button
            onClick={guardarPromptEvento}
            disabled={isSavingEventPrompt}
            className="bg-blue-600 hover:bg-blue-700 text-white"
          >
            {isSavingEventPrompt ? "Guardando..." : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (isMobile === null) return null

  /* ═══════════════════════════════════════════
      DESKTOP — vista original sin cambios
  ═══════════════════════════════════════════ */
  if (!isMobile) {
    return (
      <div className="min-h-screen bg-white flex flex-col">
        <DashboardHeader />
        {eventPromptDialog}
        <main className="flex-1 overflow-y-auto p-9">
          <div className="flex min-h-screen">
            <div className="flex flex-col flex-1 overflow-hidden">
              <motion.main
                className="flex-1 overflow-y-auto p-9"
                initial="hidden"
                animate="visible"
                variants={containerVariants}
              >
                <motion.div className="flex items-center justify-between mb-6" variants={itemVariants}>
                  <h1 className="text-2xl font-bold">Configuración</h1>
                  {can("company.manage") && <Button
                    onClick={guardarDatosEmpresa}
                    disabled={isLoadingCompany || isSavingCompany}
                    className="bg-blue-600 hover:bg-blue-700 hover:scale-95 text-white"
                  >
                    <SaveIcon className="mr-2 h-4 w-4" />
                    {empresaId ? "Actualizar empresa" : "Guardar empresa"}
                  </Button>}
                </motion.div>

                {!isTenantUser && (
                  <motion.div variants={itemVariants} className="mb-6">
                    <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[hsl(209,79%,27%)]">Estás editando la configuración de una empresa</p>
                        <p className="text-xs text-gray-600 mt-0.5">
                          El logo y los datos que guardes aquí son de la empresa seleccionada, no de la plataforma.
                        </p>
                      </div>
                      <select
                        value={selectedCompanyId}
                        onChange={(e) => seleccionarEmpresa(e.target.value)}
                        className="h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-900 shadow-sm sm:ml-auto sm:min-w-[18rem]"
                      >
                        <option value="">Selecciona una empresa…</option>
                        {companies.map((c) => (
                          <option key={c.id} value={c.id}>{c.businessName}</option>
                        ))}
                      </select>
                    </div>
                  </motion.div>
                )}

                {!isTenantUser && !empresaId ? (
                  <div className="rounded-xl border border-dashed border-gray-200 bg-white p-12 text-center">
                    <Building2 className="h-10 w-10 text-gray-200 mx-auto mb-3" />
                    <p className="text-sm text-gray-500">
                      Elige arriba la empresa cuya configuración quieres ver o modificar.
                    </p>
                  </div>
                ) : (
                <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabId)} className="w-full">
                  <TabsList className="mb-6 h-auto max-w-full flex-wrap justify-start">
                    {tabs.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}
                  </TabsList>

                  <TabsContent value="info-general">
                    <motion.div>
                      <Card className="shadow-xl">
                        <CardHeader>
                          <CardTitle>Información General</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="grid grid-cols-2">
                            {empresaId && (
                              <div className="space-y-2">
                                <Label>Logo de la Empresa</Label>
                                {logoPreview ? (
                                  <div className="border-2 border-dashed bg-white border-gray-300 rounded-lg p-6 flex flex-col items-center justify-center gap-4">
                                    <div className="w-32 h-32 bg-gray-100 rounded-lg flex items-center justify-center overflow-hidden">
                                      <img src={logoPreview} alt="Preview" className="w-full h-full object-cover" />
                                    </div>
                                    <p className="text-sm text-gray-600 text-center">Preview del logo a subir</p>
                                    <div className="flex gap-2 w-full">
                                      <Button
                                        type="button"
                                        onClick={subirLogo}
                                        disabled={isUploadingLogo}
                                        className="flex-1 bg-purple-600 hover:bg-purple-700 text-white"
                                      >
                                        {isUploadingLogo ? "Subiendo..." : "Confirmar Subida"}
                                      </Button>
                                      <Button
                                        type="button"
                                        onClick={cancelarLogoSelect}
                                        disabled={isUploadingLogo}
                                        variant="outline"
                                        className="flex-1"
                                      >
                                        Cancelar
                                      </Button>
                                    </div>
                                  </div>
                                ) : (
                                  <label className="block cursor-pointer">
                                    <input
                                      ref={logoInputRef}
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => { const f = e.target.files?.[0]; if (f) handleLogoSelect(f) }}
                                      className="hidden"
                                    />
                                    {logo ? (
                                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 flex flex-col items-center justify-center gap-3 hover:border-purple-500 transition-colors">
                                        <div className="w-32 h-32 bg-gray-100 rounded-lg flex items-center justify-center overflow-hidden">
                                          <img src={logo} alt="Logo" className="w-full h-full object-cover" />
                                        </div>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          onClick={() => logoInputRef.current?.click()}
                                          className="w-full"
                                        >
                                          Cambiar Logo
                                        </Button>
                                      </div>
                                    ) : (
                                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-12 flex flex-col items-center justify-center gap-2 hover:border-purple-500 transition-colors">
                                        <p className="text-gray-500 font-medium text-center">Utilizar mi logo</p>
                                        <Button
                                          type="button"
                                          className="mt-2"
                                          onClick={() => logoInputRef.current?.click()}
                                        >
                                          Subir Logo
                                        </Button>
                                      </div>
                                    )}
                                  </label>
                                )}
                              </div>
                            )}
                            <div className="grid grid-cols-1 mt-5 ml-3">
                              <div className="space-y-1">
                                <Label htmlFor="business-name">Razón Social</Label>
                                <Input
                                  className="bg-white"
                                  id="business-name"
                                  value={empresaData.businessName}
                                  onChange={(e) => setEmpresaData({ ...empresaData, businessName: e.target.value })}
                                />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor="trade-name">Nombre Comercial</Label>
                                <Input
                                  className="bg-white"
                                  id="trade-name"
                                  value={empresaData.tradeName}
                                  onChange={(e) => setEmpresaData({ ...empresaData, tradeName: e.target.value })}
                                />
                              </div>
                              <div className="grid grid-cols-2">
                                <div className="space-y-2">
                                  <Label htmlFor="nit">NIT</Label>
                                  <Input
                                    className="bg-white"
                                    id="nit"
                                    value={empresaData.nit}
                                    onChange={(e) => setEmpresaData({ ...empresaData, nit: e.target.value })}
                                  />
                                </div>
                                <div className="space-y-2">
                                  <Label htmlFor="dv">Dígito de Verificación</Label>
                                  <Input
                                    className="bg-white"
                                    id="dv"
                                    value={empresaData.dv}
                                    onChange={(e) => setEmpresaData({ ...empresaData, dv: e.target.value })}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                          {sellsField}
                        </CardContent>
                      </Card>
                    </motion.div>
                  </TabsContent>

                  <TabsContent value="legal">
                    <motion.div>
                      <Card className="shadow-xl">
                        <CardHeader>
                          <CardTitle>Representante Legal</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="space-y-2">
                            <Label htmlFor="legal-rep">Nombre Representante Legal</Label>
                            <Input
                              className="bg-white"
                              id="legal-rep"
                              value={empresaData.legalRepresentative}
                              onChange={(e) => setEmpresaData({ ...empresaData, legalRepresentative: e.target.value })}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="legal-rep-id">Cédula Representante Legal</Label>
                            <Input
                              className="bg-white"
                              id="legal-rep-id"
                              value={empresaData.legalRepId}
                              onChange={(e) => setEmpresaData({ ...empresaData, legalRepId: e.target.value })}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="tax-regime">Régimen Tributario</Label>
                            <Input
                              className="bg-white"
                              id="tax-regime"
                              value={empresaData.taxRegime}
                              onChange={(e) => setEmpresaData({ ...empresaData, taxRegime: e.target.value })}
                            />
                          </div>
                          {fiscalFields}
                        </CardContent>
                      </Card>
                    </motion.div>
                  </TabsContent>

                  <TabsContent value="contacto">
                    <motion.div>
                      <Card className="shadow-xl">
                        <CardHeader>
                          <CardTitle>Contacto</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="space-y-2">
                            <Label htmlFor="email">Email</Label>
                            <Input
                              className="bg-white"
                              id="email"
                              type="email"
                              value={empresaData.email}
                              onChange={(e) => setEmpresaData({ ...empresaData, email: e.target.value })}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="phone">Teléfono</Label>
                            <Input
                              className="bg-white"
                              id="phone"
                              value={empresaData.phone}
                              onChange={(e) => setEmpresaData({ ...empresaData, phone: e.target.value })}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="address">Dirección</Label>
                            <Input
                              className="bg-white"
                              id="address"
                              value={empresaData.address}
                              onChange={(e) => setEmpresaData({ ...empresaData, address: e.target.value })}
                            />
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  </TabsContent>

                  <TabsContent value="ubicacion">
                    <motion.div>
                      <Card className="shadow-xl">
                        <CardHeader>
                          <CardTitle>Ubicación</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          {placeFields}
                          <div className="space-y-2">
                            <Label htmlFor="primary-color">Color Primario</Label>
                            <div className="flex gap-2">
                              <Input
                                id="primary-color"
                                type="color"
                                value={empresaData.primaryColor}
                                onChange={(e) => setEmpresaData({ ...empresaData, primaryColor: e.target.value })}
                                className="w-12 h-10 p-1 bg-white"
                              />
                              <Input
                                value={empresaData.primaryColor}
                                onChange={(e) => setEmpresaData({ ...empresaData, primaryColor: e.target.value })}
                                className="flex-1 bg-white"
                              />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  </TabsContent>

                  <TabsContent value="pos">
                    <Card className="shadow-xl">
                      <CardHeader><CardTitle>Punto de venta</CardTitle></CardHeader>
                      <CardContent><PosSettings /></CardContent>
                    </Card>
                  </TabsContent>

                  {([["resoluciones", "Numeración de facturas"], ["cuentas", "Cuentas de cobro"], ["correo", "Correo para enviar documentos"], ["dian", "Factura electrónica"]] as [TabId, string][]).map(([id, title]) => (
                    <TabsContent key={id} value={id}>
                      <Card className="shadow-xl">
                        <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
                        <CardContent>{billingPanel(id)}</CardContent>
                      </Card>
                    </TabsContent>
                  ))}

                  <TabsContent value="integracion-ia">
                    <motion.div>
                      <Card className="shadow-xl">
                        <CardHeader>
                          <CardTitle>Integración IA</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <p className="text-sm text-gray-500">
                            Conecta un proveedor de IA para futuras funciones de contabilidad y facturación inteligente.
                            El API key se guarda cifrado — nunca se muestra de nuevo, solo indicamos si ya está configurado.
                          </p>

                          <div className="space-y-2">
                            <Label>Proveedor</Label>
                            <select
                              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                              value={aiSettings.provider}
                              onChange={(e) => setAiSettings({ ...aiSettings, provider: e.target.value })}
                            >
                              {AI_PROVIDERS.map((p) => (
                                <option key={p.value} value={p.value}>{p.label}</option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-2">
                            <Label>Modelo</Label>
                            <ModelPicker
                              provider={aiSettings.provider}
                              value={aiSettings.model}
                              onChange={(v) => setAiSettings({ ...aiSettings, model: v })}
                            />
                            <Input
                              placeholder="O escribe otro modelo"
                              value={aiSettings.model}
                              onChange={(e) => setAiSettings({ ...aiSettings, model: e.target.value })}
                            />
                          </div>

                          <div className="space-y-2">
                            <Label>Temperatura ({(aiSettings.temperature ?? 0.7).toFixed(1)})</Label>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.1}
                              value={aiSettings.temperature ?? 0.7}
                              onChange={(e) => setAiSettings({ ...aiSettings, temperature: parseFloat(e.target.value) })}
                              className="w-full accent-[hsl(209,79%,35%)]"
                            />
                          </div>

                          <div className="space-y-2">
                            <Label>API Key</Label>
                            <div className="relative">
                              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                              <Input
                                type="password"
                                className="pl-9"
                                placeholder={aiSettings.hasApiKey ? "•••••••••••••• (configurado — escribe para reemplazar)" : "Pega tu API key"}
                                value={aiApiKeyInput}
                                onChange={(e) => setAiApiKeyInput(e.target.value)}
                              />
                            </div>
                            {aiSettings.hasApiKey && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 bg-green-100 px-2 py-1 rounded-full">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Configurado
                              </span>
                            )}
                          </div>

                          <Button
                            onClick={guardarAISettings}
                            disabled={isLoadingAI || isSavingAI}
                            className="bg-blue-600 hover:bg-blue-700 hover:scale-95 text-white"
                          >
                            <SaveIcon className="mr-2 h-4 w-4" />
                            {isSavingAI ? "Guardando..." : "Guardar Integración"}
                          </Button>

                          <div className="pt-2 border-t border-gray-100 space-y-2">
                            <div className="flex items-center justify-between">
                              <Label>Instrucciones generales para la IA</Label>
                              {!isEditingSystemPrompt && (
                                <Button size="sm" variant="outline" onClick={iniciarEdicionSystemPrompt}>
                                  <Pencil className="mr-1.5 h-3.5 w-3.5" /> Editar
                                </Button>
                              )}
                            </div>
                            {isEditingSystemPrompt ? (
                              <div className="space-y-2">
                                <Textarea
                                  rows={5}
                                  className="bg-white"
                                  placeholder="Ej: Eres el asistente contable de mi empresa, responde en español y de forma concisa..."
                                  value={systemPromptDraft}
                                  onChange={(e) => setSystemPromptDraft(e.target.value)}
                                />
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    onClick={guardarSystemPrompt}
                                    disabled={isSavingSystemPrompt}
                                    className="bg-blue-600 hover:bg-blue-700 text-white"
                                  >
                                    {isSavingSystemPrompt ? "Guardando..." : "Guardar"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={isSavingSystemPrompt}
                                    onClick={() => setIsEditingSystemPrompt(false)}
                                  >
                                    Cancelar
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="bg-gray-50 border border-gray-100 rounded-lg p-3 space-y-1">
                                <p className="text-sm text-gray-600 whitespace-pre-wrap">
                                  {aiSettings.systemPrompt || DEFAULT_SYSTEM_PROMPT}
                                </p>
                                {!aiSettings.systemPrompt && (
                                  <p className="text-[11px] text-gray-400">Son las de Bi360. Puedes cambiarlas.</p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                            <div>
                              <Label>Chat Flotante</Label>
                              <p className="text-xs text-gray-500 mt-0.5">
                                Muestra una burbuja de chat en toda la app para hablar con el agente. Si la
                                desactivas, la IA sigue funcionando igual, solo se oculta el chat.
                              </p>
                            </div>
                            <Switch
                              checked={aiSettings.chatEnabled}
                              disabled={isSavingChatToggle}
                              onCheckedChange={(checked) => toggleChatEnabled(checked)}
                            />
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="shadow-xl mt-6">
                        <CardHeader>
                          <CardTitle>Qué hace sola y en qué ayuda la IA</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-6">
                          <p className="text-sm text-gray-500">
                            Activa lo que quieres usar. La causación hace sola los comprobantes contables. Las demás muestran
                            un botón de ayuda en su pantalla y necesitan un proveedor de IA configurado arriba.
                          </p>

                          <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                            <Input
                              className="pl-9"
                              placeholder="Buscar"
                              value={eventSearch}
                              onChange={(e) => setEventSearch(e.target.value)}
                            />
                          </div>

                          <div className="max-h-[520px] overflow-y-auto pr-1 space-y-6">
                            {(["facturacion", "contabilidad", "inventario", "compras", "tesoreria"] as const).map((mod) => {
                              const events = AI_EVENTS.filter((ev) => ev.module === mod && matchesEventSearch(ev))
                              if (events.length === 0) return null
                              return (
                                <div key={mod} className="space-y-2">
                                  <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                                    {MODULE_LABELS[mod]}
                                  </p>
                                  <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl overflow-hidden">
                                    {events.map((ev) => (
                                      <div key={ev.id} className="flex items-center justify-between gap-4 px-4 py-3 bg-white">
                                        <div className="min-w-0">
                                          <p className="text-sm font-semibold text-gray-800">{ev.label}</p>
                                          <p className="text-xs text-gray-500">{ev.description}</p>
                                          {!RULE_EVENTS.includes(ev.id) && <p className="text-xs text-blue-600 mt-1 line-clamp-1">Instrucción{!aiSettings.eventPrompts[ev.id] && " (la de Bi360)"}: {aiSettings.eventPrompts[ev.id] || ev.defaultPrompt}</p>}
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                          {!RULE_EVENTS.includes(ev.id) && <Button
                                            size="sm"
                                            variant="outline"
                                            aria-label={`Cambiar la instrucción de ${ev.label}`} onClick={() => abrirEditorPromptEvento(ev)}
                                          >
                                            <Pencil className="h-3.5 w-3.5" />
                                          </Button>}
                                          <Switch
                                            checked={aiSettings.enabledEvents.includes(ev.id)}
                                            disabled={savingEventId === ev.id}
                                            onCheckedChange={(checked) => toggleAIEvent(ev.id, checked)}
                                          />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )
                            })}
                            {AI_EVENTS.filter(matchesEventSearch).length === 0 && (
                              <p className="text-sm text-gray-400 text-center py-8">
                                No hay nada que coincida con &quot;{eventSearch}&quot;.
                              </p>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  </TabsContent>
                </Tabs>
                )}
              </motion.main>
            </div>
          </div>
        </main>
         <MobileBottomNav />
      </div>
    )
  }

  /* ═══════════════════════════════════════════
      MOBILE — UI mejorada
  ═══════════════════════════════════════════ */
  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <DashboardHeader />
      {eventPromptDialog}

      {/* ── Sticky top bar ── */}
      <div className="sticky top-0 z-20 bg-white border-b border-gray-100 shadow-sm px-4 py-3 flex items-center justify-between">
        <h1 className="text-base font-bold text-gray-900 tracking-tight">Configuración</h1>
        {can("company.manage") && <Button
          onClick={guardarDatosEmpresa}
          disabled={isLoadingCompany || isSavingCompany}
          size="sm"
          className="bg-violet-600 hover:bg-violet-700 active:scale-95 text-white text-xs h-9 px-3 rounded-xl shadow-md shadow-violet-200 transition-all"
        >
          <SaveIcon className="mr-1.5 h-3.5 w-3.5" />
          {isSavingCompany ? "Guardando…" : empresaId ? "Actualizar" : "Guardar"}
        </Button>}
      </div>

      {/* ── Tab bar ── */}
      <div className="sticky top-[57px] z-10 bg-white border-b border-gray-100">
        <div className="flex overflow-x-auto scrollbar-hide px-2 py-1 gap-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`
                  flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap
                  transition-all duration-200 flex-shrink-0
                  ${active
                    ? "bg-violet-600 text-white shadow-md shadow-violet-200"
                    : "text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                  }
                `}
              >
                <span className={active ? "text-white" : "text-gray-400"}>{tab.icon}</span>
                {tab.short}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Tab content ── */}
      <main className="flex-1 overflow-y-auto px-4 py-5 pb-24">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {/* ── INFO GENERAL ── */}
            {activeTab === "info-general" && (
              <div className="space-y-4">
                {empresaId && (
                  <Card className="overflow-hidden rounded-2xl border-0 shadow-sm">
                    <CardContent className="p-4">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Logo</p>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleLogoSelect(f) }}
                      />
                      {logoPreview ? (
                        <div className="flex items-center gap-4">
                          <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 flex-shrink-0">
                            <img src={logoPreview} alt="preview" className="w-full h-full object-cover" />
                          </div>
                          <div className="flex flex-col gap-2 flex-1">
                            <p className="text-xs text-gray-500">¿Confirmar esta imagen?</p>
                            <Button
                              onClick={subirLogo}
                              disabled={isUploadingLogo}
                              size="sm"
                              className="bg-violet-600 hover:bg-violet-700 text-white rounded-xl h-9 text-xs w-full"
                            >
                              <Upload size={13} className="mr-1.5" />
                              {isUploadingLogo ? "Subiendo…" : "Confirmar"}
                            </Button>
                            <Button
                              onClick={cancelarLogoSelect}
                              disabled={isUploadingLogo}
                              size="sm"
                              variant="outline"
                              className="rounded-xl h-9 text-xs w-full"
                            >
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-4">
                          <div
                            onClick={() => logoInputRef.current?.click()}
                            className="w-20 h-20 rounded-2xl overflow-hidden bg-gray-100 border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-violet-400 transition-colors flex-shrink-0"
                          >
                            {logo
                              ? <img src={logo} alt="logo" className="w-full h-full object-cover" />
                              : <Camera size={22} className="text-gray-400" />
                            }
                          </div>
                          <div>
                            <p className="text-sm font-medium text-gray-800">{logo ? "Logo actual" : "Sin logo"}</p>
                            <p className="text-xs text-gray-500 mt-0.5 mb-2">{logo ? "Toca para cambiar" : "Sube el logo de tu empresa"}</p>
                            <Button
                              onClick={() => logoInputRef.current?.click()}
                              size="sm"
                              variant="outline"
                              className="rounded-xl h-8 text-xs border-violet-300 text-violet-700 hover:bg-violet-50"
                            >
                              <Upload size={12} className="mr-1.5" />{logo ? "Cambiar" : "Subir Logo"}
                            </Button>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                <Card className="rounded-2xl border-0 shadow-sm">
                  <CardContent className="p-4 space-y-4">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Datos de empresa</p>
                    <MobileField label="Razón Social">
                      <Input
                        className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                        value={empresaData.businessName}
                        onChange={(e) => setEmpresaData({ ...empresaData, businessName: e.target.value })}
                        placeholder="Nombre legal de la empresa"
                      />
                    </MobileField>
                    <MobileField label="Nombre Comercial">
                      <Input
                        className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                        value={empresaData.tradeName}
                        onChange={(e) => setEmpresaData({ ...empresaData, tradeName: e.target.value })}
                        placeholder="Nombre comercial"
                      />
                    </MobileField>
                    <div className="grid grid-cols-2 gap-3">
                      <MobileField label="NIT">
                        <Input
                          className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                          value={empresaData.nit}
                          onChange={(e) => setEmpresaData({ ...empresaData, nit: e.target.value })}
                          placeholder="000000000"
                        />
                      </MobileField>
                      <MobileField label="Dígito verif.">
                        <Input
                          className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                          value={empresaData.dv}
                          onChange={(e) => setEmpresaData({ ...empresaData, dv: e.target.value })}
                          placeholder="0"
                        />
                      </MobileField>
                    </div>
                    {sellsField}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* ── LEGAL ── */}
            {activeTab === "legal" && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="p-4 space-y-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Representante Legal</p>
                  <MobileField label="Nombre">
                    <Input
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.legalRepresentative}
                      onChange={(e) => setEmpresaData({ ...empresaData, legalRepresentative: e.target.value })}
                      placeholder="Nombre completo"
                    />
                  </MobileField>
                  <MobileField label="Cédula">
                    <Input
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.legalRepId}
                      onChange={(e) => setEmpresaData({ ...empresaData, legalRepId: e.target.value })}
                      placeholder="Número de cédula"
                    />
                  </MobileField>
                  <MobileField label="Régimen Tributario">
                    <Input
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.taxRegime}
                      onChange={(e) => setEmpresaData({ ...empresaData, taxRegime: e.target.value })}
                      placeholder="Régimen tributario"
                    />
                  </MobileField>
                  {fiscalFields}
                </CardContent>
              </Card>
            )}

            {/* ── CONTACTO ── */}
            {activeTab === "contacto" && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="p-4 space-y-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Datos de Contacto</p>
                  <MobileField label="Email">
                    <Input
                      type="email"
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.email}
                      onChange={(e) => setEmpresaData({ ...empresaData, email: e.target.value })}
                      placeholder="correo@empresa.com"
                    />
                  </MobileField>
                  <MobileField label="Teléfono">
                    <Input
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.phone}
                      onChange={(e) => setEmpresaData({ ...empresaData, phone: e.target.value })}
                      placeholder="+57 300 000 0000"
                    />
                  </MobileField>
                  <MobileField label="Dirección">
                    <Input
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={empresaData.address}
                      onChange={(e) => setEmpresaData({ ...empresaData, address: e.target.value })}
                      placeholder="Calle, carrera, número..."
                    />
                  </MobileField>
                </CardContent>
              </Card>
            )}

            {/* ── UBICACIÓN ── */}
            {activeTab === "ubicacion" && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="p-4 space-y-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Ubicación</p>
                  {placeFields}
                  <MobileField label="Color Primario">
                    <div className="flex items-center gap-3">
                      <div className="relative flex-shrink-0">
                        <input
                          type="color"
                          value={empresaData.primaryColor}
                          onChange={(e) => setEmpresaData({ ...empresaData, primaryColor: e.target.value })}
                          className="w-11 h-11 rounded-xl border border-gray-200 cursor-pointer p-0.5 bg-white"
                        />
                        <Palette size={14} className="absolute bottom-1 right-1 text-white pointer-events-none drop-shadow-sm" />
                      </div>
                      <Input
                        value={empresaData.primaryColor}
                        onChange={(e) => setEmpresaData({ ...empresaData, primaryColor: e.target.value })}
                        className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm font-mono flex-1"
                        placeholder="#1D4ED8"
                      />
                    </div>
                    <div
                      className="h-2.5 rounded-full mt-2 transition-all duration-300"
                      style={{ backgroundColor: empresaData.primaryColor }}
                    />
                  </MobileField>
                </CardContent>
              </Card>
            )}

            {/* ── RESOLUCIONES ── */}
            {activeTab === "pos" && <PosSettings />}

            {billingPanel(activeTab)}

            {/* ── INTEGRACIÓN IA ── */}
            {activeTab === "integracion-ia" && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="p-4 space-y-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Integración IA</p>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    Conecta un proveedor de IA para futuras funciones de contabilidad y facturación inteligente.
                    El API key se guarda cifrado — nunca se muestra de nuevo.
                  </p>

                  <MobileField label="Proveedor">
                    <select
                      className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      value={aiSettings.provider}
                      onChange={(e) => setAiSettings({ ...aiSettings, provider: e.target.value })}
                    >
                      {AI_PROVIDERS.map((p) => (
                        <option key={p.value} value={p.value}>{p.label}</option>
                      ))}
                    </select>
                  </MobileField>

                  <MobileField label="Modelo">
                    <div className="space-y-2">
                      <ModelPicker
                        provider={aiSettings.provider}
                        value={aiSettings.model}
                        onChange={(v) => setAiSettings({ ...aiSettings, model: v })}
                      />
                      <Input
                        className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                        placeholder="O escribe otro modelo"
                        value={aiSettings.model}
                        onChange={(e) => setAiSettings({ ...aiSettings, model: e.target.value })}
                      />
                    </div>
                  </MobileField>

                  <MobileField label={`Temperatura (${(aiSettings.temperature ?? 0.7).toFixed(1)})`}>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={aiSettings.temperature ?? 0.7}
                      onChange={(e) => setAiSettings({ ...aiSettings, temperature: parseFloat(e.target.value) })}
                      className="w-full accent-[hsl(209,79%,35%)]"
                    />
                  </MobileField>

                  <MobileField label="API Key">
                    <Input
                      type="password"
                      className="h-11 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-sm"
                      placeholder={aiSettings.hasApiKey ? "•••••••••••• (configurado)" : "Pega tu API key"}
                      value={aiApiKeyInput}
                      onChange={(e) => setAiApiKeyInput(e.target.value)}
                    />
                  </MobileField>

                  {aiSettings.hasApiKey && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 bg-green-100 px-2 py-1 rounded-full">
                      <CheckCircle2 size={12} /> Configurado
                    </span>
                  )}

                  <Button
                    onClick={guardarAISettings}
                    disabled={isLoadingAI || isSavingAI}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
                  >
                    <SaveIcon className="mr-2 h-4 w-4" />
                    {isSavingAI ? "Guardando..." : "Guardar Integración"}
                  </Button>

                  <div className="pt-3 border-t border-gray-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold text-gray-600">Instrucciones generales para la IA</Label>
                      {!isEditingSystemPrompt && (
                        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={iniciarEdicionSystemPrompt}>
                          <Pencil className="mr-1 h-3 w-3" /> Editar
                        </Button>
                      )}
                    </div>
                    {isEditingSystemPrompt ? (
                      <div className="space-y-2">
                        <Textarea
                          rows={5}
                          className="rounded-xl border-gray-200 bg-white text-sm"
                          placeholder="Ej: Eres el asistente contable de mi empresa..."
                          value={systemPromptDraft}
                          onChange={(e) => setSystemPromptDraft(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={guardarSystemPrompt}
                            disabled={isSavingSystemPrompt}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white rounded-xl h-9 text-xs"
                          >
                            {isSavingSystemPrompt ? "Guardando..." : "Guardar"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isSavingSystemPrompt}
                            className="rounded-xl h-9 text-xs"
                            onClick={() => setIsEditingSystemPrompt(false)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-50 border border-gray-100 rounded-xl p-3 space-y-1">
                        <p className="text-xs text-gray-600 whitespace-pre-wrap">
                          {aiSettings.systemPrompt || DEFAULT_SYSTEM_PROMPT}
                        </p>
                        {!aiSettings.systemPrompt && (
                          <p className="text-[10px] text-gray-400">Son las de Bi360. Puedes cambiarlas.</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                    <div className="pr-3">
                      <Label className="text-xs font-semibold text-gray-600">Chat Flotante</Label>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Burbuja de chat visible en toda la app. Si la desactivas, la IA sigue funcionando.
                      </p>
                    </div>
                    <Switch
                      checked={aiSettings.chatEnabled}
                      disabled={isSavingChatToggle}
                      onCheckedChange={(checked) => toggleChatEnabled(checked)}
                    />
                  </div>
                </CardContent>
              </Card>
            )}

            {/* ── EVENTOS DE AUTOMATIZACIÓN IA ── */}
            {activeTab === "integracion-ia" && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="p-4 space-y-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Qué hace sola y en qué ayuda la IA</p>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    Activa lo que quieres usar. La causación hace sola los comprobantes contables. Las demás muestran
                            un botón de ayuda en su pantalla y necesitan un proveedor de IA configurado arriba.
                  </p>

                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                    <Input
                      className="h-10 rounded-xl border-gray-200 bg-gray-50 focus:bg-white text-xs pl-8"
                      placeholder="Buscar"
                      value={eventSearch}
                      onChange={(e) => setEventSearch(e.target.value)}
                    />
                  </div>

                  <div className="max-h-[420px] overflow-y-auto pr-1 space-y-4">
                    {(["facturacion", "contabilidad", "inventario", "compras", "tesoreria"] as const).map((mod) => {
                      const events = AI_EVENTS.filter((ev) => ev.module === mod && matchesEventSearch(ev))
                      if (events.length === 0) return null
                      return (
                        <div key={mod} className="space-y-2">
                          <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">
                            {MODULE_LABELS[mod]}
                          </p>
                          <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                            {events.map((ev) => (
                              <div key={ev.id} className="flex items-center justify-between gap-3 px-3 py-3 bg-gray-50/50">
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-gray-800">{ev.label}</p>
                                  <p className="text-[11px] text-gray-500 mt-0.5">{ev.description}</p>
                                  {!RULE_EVENTS.includes(ev.id) && <p className="text-[11px] text-blue-600 mt-1 line-clamp-1">Instrucción{!aiSettings.eventPrompts[ev.id] && " (la de Bi360)"}: {aiSettings.eventPrompts[ev.id] || ev.defaultPrompt}</p>}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!RULE_EVENTS.includes(ev.id) && <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 w-7 p-0"
                                    aria-label={`Cambiar la instrucción de ${ev.label}`} onClick={() => abrirEditorPromptEvento(ev)}
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </Button>}
                                  <Switch
                                    checked={aiSettings.enabledEvents.includes(ev.id)}
                                    disabled={savingEventId === ev.id}
                                    onCheckedChange={(checked) => toggleAIEvent(ev.id, checked)}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                    {AI_EVENTS.filter(matchesEventSearch).length === 0 && (
                      <p className="text-xs text-gray-400 text-center py-8">
                        No hay nada que coincida con &quot;{eventSearch}&quot;.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
 <MobileBottomNav />
      <div className="h-6 bg-gray-50" />
    </div>
  )
}

/* ─── Helpers ─────────────────────────────────────────────── */
function MobileField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-gray-600">{label}</Label>
      {children}
    </div>
  )
}
