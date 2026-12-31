"use client";

import React, { useEffect, useMemo, useState } from "react";
import toast, { Toaster } from "react-hot-toast";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DashboardHeader } from "@/components/dashboard-header";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MODULE_CATALOG, moduleName } from "@/lib/nav-access";
import { buildTenantUrl } from "@/lib/tenant";
import {
  Building2, ShieldAlert, HardDrive, Users, DollarSign,
  AlertTriangle, Ban, Pencil, RefreshCw,
} from "lucide-react";

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/";

type Plan = {
  id: string; code: string; name: string; description: string | null;
  monthlyPrice: number; currency: string; modules: string[]; active: boolean; companies?: number;
};

type CompanyMetrics = {
  id: string; businessName: string; slug: string; nit: string;
  active: boolean; isDemo: boolean; createdAt: string;
  plan: { id: string; code: string; name: string; monthlyPrice: number; currency: string } | null;
  subscription: string; billingCycle: "MONTHLY" | "ANNUAL";
  subscribedAt: string | null; nextBillingDate: string | null; nextChargeAmount: number;
  modules: string[]; extraModules: string[];
  dbSizeBytes: number | null;
  users: number | null; activeUsers: number | null; invoices: number | null;
  customers: number | null; products: number | null;
  lastActivityAt: string | null; error: string | null;
  logins?: { email: string; active: boolean; admin: boolean }[];
  senderEmail?: string | null;
};

type Metrics = {
  totals: {
    companies: number; activeCompanies: number; demoCompanies: number;
    pastDue: number; suspended: number; mrr: number;
    users: number; invoices: number; dbSizeBytes: number;
  };
  companies: CompanyMetrics[];
};

const SUBSCRIPTION_LABELS: Record<string, { label: string; className: string }> = {
  TRIAL: { label: "Prueba", className: "bg-blue-100 text-blue-700" },
  ACTIVE: { label: "Al día", className: "bg-green-100 text-green-700" },
  PAST_DUE: { label: "Pago vencido", className: "bg-amber-100 text-amber-700" },
  SUSPENDED: { label: "Suspendida", className: "bg-red-100 text-red-700" },
  CANCELLED: { label: "Cancelada", className: "bg-gray-200 text-gray-600" },
};

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatMoney(value: number, currency = "COP"): string {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

/**
 * Espejo de nextBillingDate en api/src/modules/admin/metrics.service.js.
 * Se duplica solo para previsualizar el resultado mientras se edita el
 * formulario; el valor que manda es siempre el que calcula el backend.
 */
function previewNextBilling(anchorISO: string, cycle: string, today = new Date()): Date | null {
  if (!anchorISO) return null;

  const [y, m, d] = anchorISO.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;

  const lastDayOf = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
  const build = (year: number, month: number) => new Date(year, month, Math.min(d, lastDayOf(year, month)));
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (cycle === "ANNUAL") {
    const thisYear = build(today.getFullYear(), m - 1);
    return thisYear >= startOfToday ? thisYear : build(today.getFullYear() + 1, m - 1);
  }

  const thisMonth = build(today.getFullYear(), today.getMonth());
  return thisMonth >= startOfToday ? thisMonth : build(today.getFullYear(), today.getMonth() + 1);
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

function KpiCard({ icon: Icon, label, value, hint, tone = "default" }: {
  icon: any; label: string; value: string; hint?: string;
  tone?: "default" | "warning" | "danger" | "success";
}) {
  const tones = {
    default: "text-[hsl(209,79%,27%)] bg-blue-50",
    success: "text-green-700 bg-green-50",
    warning: "text-amber-700 bg-amber-50",
    danger: "text-red-700 bg-red-50",
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex items-start gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`}>
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">{label}</p>
        <p className="text-2xl font-black text-gray-900 mt-0.5 truncate">{value}</p>
        {hint && <p className="text-[11px] text-gray-500 mt-0.5">{hint}</p>}
      </div>
    </div>
  );
}

/**
 * Módulos contratados como "activos / total" con puntos.
 *
 * Listar los 11 nombres en cada fila inflaba la tabla a 150px por empresa y
 * hacía imposible comparar de un vistazo. El detalle sigue disponible: al
 * pasar el ratón se muestra la lista completa.
 */
function ModulesCell({ modules }: { modules: string[] }) {
  const sellable = MODULE_CATALOG.filter((m) => !m.core);
  const active = sellable.filter((m) => modules.includes(m.code));

  if (active.length === 0) {
    return <span className="text-[11px] font-bold text-red-600 whitespace-nowrap">Sin módulos</span>;
  }

  return (
    <div className="flex items-center gap-2.5" title={active.map((m) => m.name).join(" · ")}>
      <span className="text-sm font-bold text-gray-900 tabular-nums whitespace-nowrap">
        {active.length}
        <span className="text-gray-400 font-semibold"> / {sellable.length}</span>
      </span>
      <div className="flex gap-[3px]">
        {sellable.map((m) => (
          <span key={m.code}
            className={`w-1.5 h-4 rounded-full ${modules.includes(m.code) ? "bg-[hsl(209,79%,45%)]" : "bg-gray-200"}`} />
        ))}
      </div>
    </div>
  );
}

/** Con qué correos entra la empresa y desde cuál les escribe a sus clientes. */
function EmailsCell({ company }: { company: CompanyMetrics }) {
  const [all, setAll] = useState(false);
  const logins = company.logins ?? [];
  const shown = all ? logins : logins.slice(0, 2);
  if (company.error) return <span className="text-sm text-gray-400">—</span>;

  return (
    <div className="space-y-2 min-w-[230px]">
      <div>
        <p className="text-[11px] text-gray-500">Entra con</p>
        {shown.map((u) => (
          <p key={u.email} className="text-sm text-gray-900 break-all">
            {u.email}
            {u.admin && <span className="text-[11px] text-gray-500"> (administrador)</span>}
            {!u.active && <span className="text-[11px] text-red-600"> (inactivo)</span>}
          </p>
        ))}
        {logins.length === 0 && <p className="text-sm font-semibold text-red-600">No tiene usuarios</p>}
        {logins.length > 2 && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="text-[11px] font-bold text-blue-600 hover:underline">
            {all ? "Ver menos" : `Ver los ${logins.length}`}
          </button>
        )}
      </div>
      <div>
        <p className="text-[11px] text-gray-500">Envía facturas desde</p>
        {company.senderEmail
          ? <p className="text-sm text-gray-900 break-all">{company.senderEmail}</p>
          : <p className="text-sm font-semibold text-amber-700">Sin correo conectado</p>}
      </div>
    </div>
  );
}

export function PlatformDashboard() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(false);

  // Empresa cuya suscripción se está editando. Los planes en sí se
  // parametrizan en /admin/planes; aquí solo se asignan.
  const [editing, setEditing] = useState<CompanyMetrics | null>(null);
  const [subForm, setSubForm] = useState({
    planId: "", subscription: "ACTIVE", billingCycle: "MONTHLY",
    subscribedAt: "", extraModules: [] as string[],
  });
  const [savingSub, setSavingSub] = useState(false);

  const getToken = () => { try { return sessionStorage.getItem("token"); } catch { return null; } };

  useEffect(() => {
    try {
      const permissions: string[] = JSON.parse(localStorage.getItem("permissions") || "[]");
      setAuthorized(permissions.includes("platform.companies.read"));
    } catch { setAuthorized(false); }
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}) };

      const [mRes, pRes] = await Promise.all([
        fetch(`${apiBase}admin/metrics`, { headers }),
        fetch(`${apiBase}admin/plans`, { headers }),
      ]);

      if (mRes.ok) setMetrics((await mRes.json()).data);
      if (pRes.ok) setPlans((await pRes.json()).data);
    } catch {
      toast.error("No se pudieron cargar las métricas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (authorized) load(); }, [authorized]);

  const openSubscription = (company: CompanyMetrics) => {
    setEditing(company);
    setSubForm({
      planId: company.plan?.id ?? "",
      subscription: company.subscription,
      billingCycle: company.billingCycle ?? "MONTHLY",
      // <input type="date"> necesita YYYY-MM-DD.
      subscribedAt: (company.subscribedAt ?? company.createdAt).slice(0, 10),
      extraModules: company.extraModules ?? [],
    });
  };

  const saveSubscription = async () => {
    if (!editing) return;
    setSavingSub(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}admin/companies/${editing.id}/subscription`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          planId: subForm.planId || null,
          subscription: subForm.subscription,
          billingCycle: subForm.billingCycle,
          subscribedAt: subForm.subscribedAt || null,
          extraModules: subForm.extraModules,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo guardar"); return; }

      toast.success("Suscripción actualizada");
      setEditing(null);
      await load();
    } catch {
      toast.error("No se pudo guardar");
    } finally {
      setSavingSub(false);
    }
  };

  // Cuántas empresas y cuánto ingreso aporta cada plan. Solo cuenta lo
  // facturable: igual que el MRR, deja fuera demos, inactivas y suspendidas.
  const planBreakdown = useMemo(() => {
    const companies = metrics?.companies ?? [];

    const rows = plans.map((plan) => {
      const assigned = companies.filter((c) => c.plan?.id === plan.id);
      const billable = assigned.filter(
        (c) => c.active && !c.isDemo && (c.subscription === "ACTIVE" || c.subscription === "PAST_DUE")
      );
      return {
        id: plan.id,
        name: plan.name,
        monthlyPrice: plan.monthlyPrice,
        currency: plan.currency,
        modules: plan.modules.filter((m) => m !== "core").length,
        companies: assigned.length,
        billableCompanies: billable.length,
        revenue: billable.length * plan.monthlyPrice,
      };
    });

    const withoutPlan = companies.filter((c) => !c.plan).length;
    return { rows: rows.sort((a, b) => b.revenue - a.revenue), withoutPlan };
  }, [plans, metrics]);

  // Adelanto de cuándo y cuánto se cobrará con lo que hay en el formulario.
  const subscriptionPreview = useMemo(() => {
    const next = previewNextBilling(subForm.subscribedAt, subForm.billingCycle);
    if (!next) return null;

    const plan = plans.find((p) => p.id === subForm.planId);
    const amount = plan
      ? formatMoney(subForm.billingCycle === "ANNUAL" ? plan.monthlyPrice * 12 : plan.monthlyPrice, plan.currency)
      : null;

    return { date: next.toLocaleDateString("es-CO", { day: "2-digit", month: "long", year: "numeric" }), amount };
  }, [subForm.subscribedAt, subForm.billingCycle, subForm.planId, plans]);

  const toggleModule = (list: string[], code: string) =>
    list.includes(code) ? list.filter((c) => c !== code) : [...list, code];

  const sellableModules = useMemo(() => MODULE_CATALOG.filter((m) => !m.core), []);

  if (authorized === false) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-gray-50 px-6 text-center">
        <ShieldAlert className="h-12 w-12 text-red-500" />
        <h1 className="text-xl font-bold text-gray-900">No tienes acceso a este panel</h1>
        <Button onClick={() => router.push("/")}>Volver</Button>
      </div>
    );
  }

  if (authorized === null) return null;

  const t = metrics?.totals;

  return (
    <div className="min-h-screen bg-gray-50 pb-24 lg:pb-0">
      <Toaster position="top-right" />
      <DashboardHeader />

      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Panel de plataforma</h1>
            <p className="text-sm text-gray-500 mt-0.5">Estado, consumo y suscripción de cada empresa</p>
          </div>
          <Button variant="ghost" onClick={load} disabled={loading} className="rounded-xl font-bold text-gray-600 hover:bg-gray-100">
            <RefreshCw size={16} className={`mr-2 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </Button>
        </div>

        {/* ── KPIs ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
          <KpiCard icon={DollarSign} label="Ingreso mensual" value={t ? formatMoney(t.mrr) : "—"}
            hint={t ? `${t.activeCompanies} empresas activas` : undefined} tone="success" />
          <KpiCard icon={Building2} label="Empresas" value={t ? String(t.companies) : "—"}
            hint={t ? `${t.demoCompanies} de demostración` : undefined} />
          <KpiCard icon={Users} label="Usuarios registrados" value={t ? String(t.users) : "—"}
            hint={t ? `${t.invoices} facturas emitidas` : undefined} />
          <KpiCard icon={HardDrive} label="Almacenamiento" value={t ? formatBytes(t.dbSizeBytes) : "—"}
            hint="Suma de todas las bases de datos" />
        </div>

        {(t?.pastDue || t?.suspended) ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
            {t.pastDue > 0 && <KpiCard icon={AlertTriangle} label="Pago vencido" value={String(t.pastDue)} hint="Siguen operando" tone="warning" />}
            {t.suspended > 0 && <KpiCard icon={Ban} label="Suspendidas" value={String(t.suspended)} hint="Sin acceso a sus módulos" tone="danger" />}
          </div>
        ) : null}

        {/* ── Desglose por plan ── */}
        <div className="mb-8">
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h2 className="text-sm font-black text-gray-900 uppercase tracking-widest">Por plan</h2>
            <a href="/admin/planes" className="text-[11px] font-bold text-blue-600 hover:underline">
              Parametrizar planes →
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {planBreakdown.rows.map((row) => (
              <div key={row.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-black text-gray-900">{row.name}</p>
                  <p className="text-[11px] font-semibold text-gray-400 whitespace-nowrap">
                    {formatMoney(row.monthlyPrice, row.currency)}/mes
                  </p>
                </div>
                <p className="text-3xl font-black text-gray-900 mt-2 leading-none">{row.companies}</p>
                <p className="text-[11px] text-gray-500 mt-1">
                  empresa(s) · {row.modules} módulos
                </p>
                <p className="text-sm font-bold text-green-700 mt-3 pt-3 border-t border-gray-50">
                  {formatMoney(row.revenue, row.currency)}
                  <span className="text-[11px] font-semibold text-gray-400"> /mes facturable</span>
                </p>
                {row.companies !== row.billableCompanies && (
                  <p className="text-[10px] text-amber-700 mt-1">
                    {row.companies - row.billableCompanies} no factura(n): demo, inactiva o suspendida
                  </p>
                )}
              </div>
            ))}

            {planBreakdown.withoutPlan > 0 && (
              <div className="bg-white rounded-2xl border border-red-100 shadow-sm p-5">
                <p className="text-sm font-black text-red-700">Sin plan</p>
                <p className="text-3xl font-black text-gray-900 mt-2 leading-none">{planBreakdown.withoutPlan}</p>
                <p className="text-[11px] text-gray-500 mt-1">empresa(s) sin plan asignado</p>
                <p className="text-[10px] text-red-600 mt-3 pt-3 border-t border-gray-50 leading-relaxed">
                  Sin plan no tienen ningún módulo: solo pueden entrar y ver su configuración.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── Detalle por empresa ── */}
        <h2 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-3">Empresas</h2>
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1240px]">
                <thead className="bg-gray-50/80 border-b border-gray-100">
                  <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                    <th className="px-5 py-2.5">Empresa</th>
                    <th className="px-5 py-2.5">Correos</th>
                    <th className="px-5 py-2.5">Plan</th>
                    <th className="px-5 py-2.5">Estado</th>
                    <th className="px-5 py-2.5 whitespace-nowrap">Próx. cobro</th>
                    <th className="px-5 py-2.5 text-right">Usuarios</th>
                    <th className="px-5 py-2.5 text-right">Facturas</th>
                    <th className="px-5 py-2.5 text-right">Disco</th>
                    <th className="px-5 py-2.5">Módulos</th>
                    <th className="px-5 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {metrics?.companies.map((c) => {
                    const status = SUBSCRIPTION_LABELS[c.subscription] ?? { label: c.subscription, className: "bg-gray-100 text-gray-600" };
                    return (
                      <tr key={c.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-gray-900 whitespace-nowrap">{c.businessName}</span>
                            {c.isDemo && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 shrink-0">Demo</span>}
                            {!c.active && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 shrink-0">Inactiva</span>}
                          </div>
                          <a href={buildTenantUrl(c.slug)} target="_blank" rel="noreferrer"
                            className="text-[11px] text-gray-400 hover:text-blue-600 hover:underline">
                            {c.slug}
                          </a>
                          {c.error && <p className="text-[11px] text-red-600 mt-0.5">Su BD no respondió: {c.error}</p>}
                        </td>
                        <td className="px-5 py-3.5 align-top"><EmailsCell company={c} /></td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {c.plan ? (
                            <>
                              <p className="text-sm font-semibold text-gray-900">{c.plan.name}</p>
                              <p className="text-[11px] text-gray-500 tabular-nums">{formatMoney(c.plan.monthlyPrice, c.plan.currency)}/mes</p>
                            </>
                          ) : <span className="text-sm font-semibold text-red-600">Sin plan</span>}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${status.className}`}>{status.label}</span>
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm text-gray-700 tabular-nums">{formatDate(c.nextBillingDate)}</span>
                            <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              c.billingCycle === "ANNUAL" ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-500"
                            }`}>
                              {c.billingCycle === "ANNUAL" ? "Anual" : "Mensual"}
                            </span>
                          </div>
                          {c.plan && (
                            <p className="text-[11px] text-gray-500 tabular-nums">
                              {formatMoney(c.nextChargeAmount, c.plan.currency)}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-sm font-semibold text-gray-900 text-right tabular-nums">{c.users ?? "—"}</td>
                        <td className="px-5 py-3.5 text-sm font-semibold text-gray-900 text-right tabular-nums">{c.invoices ?? "—"}</td>
                        <td className="px-5 py-3.5 text-sm text-gray-600 text-right tabular-nums whitespace-nowrap">{formatBytes(c.dbSizeBytes)}</td>
                        <td className="px-5 py-3.5">
                          <ModulesCell modules={c.modules} />
                        </td>
                        <td className="px-5 py-3.5">
                          <Button variant="ghost" size="sm" onClick={() => openSubscription(c)}
                            className="rounded-lg text-blue-600 hover:bg-blue-50" title="Editar suscripción">
                            <Pencil size={16} />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!loading && metrics?.companies.length === 0 && (
              <p className="text-sm text-gray-500 text-center py-10">Todavía no hay empresas registradas.</p>
            )}
          </div>
      </main>

      {/* ── Suscripción de una empresa ── */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg p-0 gap-0 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-gray-100">
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">Suscripción</DialogTitle>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{editing?.businessName}</p>
          </div>

          <div className="px-6 py-5 space-y-5 max-h-[60vh] overflow-y-auto">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Plan</Label>
              <select value={subForm.planId} onChange={(e) => setSubForm({ ...subForm, planId: e.target.value })}
                className="h-12 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 shadow-sm focus:ring-2 focus:ring-blue-900">
                <option value="">Sin plan</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} — {formatMoney(p.monthlyPrice, p.currency)}/mes</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Estado</Label>
                <select value={subForm.subscription} onChange={(e) => setSubForm({ ...subForm, subscription: e.target.value })}
                  className="h-12 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 shadow-sm focus:ring-2 focus:ring-blue-900">
                  {Object.entries(SUBSCRIPTION_LABELS).map(([value, { label }]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Ciclo de cobro</Label>
                <select value={subForm.billingCycle} onChange={(e) => setSubForm({ ...subForm, billingCycle: e.target.value })}
                  className="h-12 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 shadow-sm focus:ring-2 focus:ring-blue-900">
                  <option value="MONTHLY">Mensual</option>
                  <option value="ANNUAL">Anual</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="subscribedAt" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">
                Fecha de inicio de la suscripción
              </Label>
              <Input id="subscribedAt" type="date" value={subForm.subscribedAt}
                onChange={(e) => setSubForm({ ...subForm, subscribedAt: e.target.value })}
                className="h-12 rounded-xl border-gray-200 text-sm" />
              <p className="text-[11px] text-gray-500 ml-1 leading-relaxed">
                El cobro cae en el aniversario de este día. Por defecto es la fecha de alta de la empresa.
                {subscriptionPreview && (
                  <> Próximo cobro: <span className="font-bold text-gray-700">{subscriptionPreview.date}</span>
                    {subscriptionPreview.amount !== null && <> por <span className="font-bold text-gray-700">{subscriptionPreview.amount}</span></>}.
                  </>
                )}
              </p>
            </div>

            {(subForm.subscription === "SUSPENDED" || subForm.subscription === "CANCELLED") && (
              <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded-xl p-3 leading-relaxed">
                Con este estado la empresa pierde el acceso a todos sus módulos: solo podrá entrar y ver su configuración.
              </p>
            )}

            <div className="flex flex-col gap-2">
              <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Módulos extra</Label>
              <p className="text-[11px] text-gray-500 -mt-1">
                Se suman a los del plan, sin cambiárselo. Los que ya vienen en el plan aparecen marcados en azul.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {sellableModules.map((m) => {
                  const selectedPlan = plans.find((p) => p.id === subForm.planId);
                  const inPlan = selectedPlan?.modules.includes(m.code) ?? false;
                  const isExtra = subForm.extraModules.includes(m.code);
                  return (
                    <label key={m.code}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        inPlan ? "bg-blue-50 border-blue-100 text-blue-800"
                          : isExtra ? "bg-green-50 border-green-200 text-green-800"
                          : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                      }`}>
                      <input type="checkbox" checked={inPlan || isExtra} disabled={inPlan}
                        onChange={() => setSubForm({ ...subForm, extraModules: toggleModule(subForm.extraModules, m.code) })}
                        className="accent-[hsl(209,79%,27%)]" />
                      <span className="font-semibold">{m.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex gap-3">
            <Button variant="ghost" onClick={() => setEditing(null)} className="flex-1 h-12 rounded-xl font-bold text-gray-500">Cancelar</Button>
            <Button onClick={saveSubscription} disabled={savingSub}
              className="flex-[2] h-12 rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-black disabled:opacity-50">
              {savingSub ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <MobileBottomNav />
    </div>
  );
}
