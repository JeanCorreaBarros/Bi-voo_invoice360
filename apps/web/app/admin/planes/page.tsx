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
import { MODULE_CATALOG } from "@/lib/nav-access";
import { ShieldAlert, Plus, Pencil, Check, Trash2, Power } from "lucide-react";

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/";

type Plan = {
  id: string; code: string; name: string; description: string | null;
  monthlyPrice: number; currency: string; modules: string[];
  active: boolean; companies?: number;
};

function formatMoney(value: number, currency = "COP"): string {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

export default function PlanesAdminPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    code: "", name: "", description: "", monthlyPrice: "", currency: "COP",
    modules: [] as string[], active: true,
  });

  const getToken = () => { try { return sessionStorage.getItem("token"); } catch { return null; } };

  useEffect(() => {
    try {
      const permissions: string[] = JSON.parse(localStorage.getItem("permissions") || "[]");
      setAuthorized(permissions.includes("platform.plans.manage"));
    } catch { setAuthorized(false); }
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}admin/plans`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (res.ok) setPlans((await res.json()).data);
    } catch {
      toast.error("No se pudieron cargar los planes");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (authorized) load(); }, [authorized]);

  const open = (plan: Plan | "new") => {
    setEditing(plan);
    setForm(plan === "new"
      ? { code: "", name: "", description: "", monthlyPrice: "", currency: "COP", modules: [], active: true }
      : {
          code: plan.code, name: plan.name, description: plan.description ?? "",
          monthlyPrice: String(plan.monthlyPrice), currency: plan.currency,
          modules: plan.modules, active: plan.active,
        });
  };

  const save = async () => {
    const isNew = editing === "new";

    if (!form.name || (isNew && !form.code)) {
      toast.error("El plan necesita código y nombre");
      return;
    }

    setSaving(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}admin/plans${isNew ? "" : `/${(editing as Plan).id}`}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          ...(isNew ? { code: form.code } : {}),
          name: form.name,
          description: form.description,
          monthlyPrice: Number(form.monthlyPrice || 0),
          currency: form.currency,
          modules: form.modules,
          active: form.active,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo guardar el plan"); return; }

      toast.success(isNew ? "Plan creado" : "Plan actualizado");
      setEditing(null);
      await load();
    } catch {
      toast.error("No se pudo guardar el plan");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (plan: Plan) => {
    if ((plan.companies ?? 0) > 0) {
      toast.error(`${plan.companies} empresa(s) tienen este plan. Cámbialas antes de eliminarlo.`);
      return;
    }

    setSaving(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}admin/plans/${plan.id}`, {
        method: "DELETE",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo eliminar"); return; }

      toast.success("Plan eliminado");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggleModule = (code: string) =>
    setForm((f) => ({
      ...f,
      modules: f.modules.includes(code) ? f.modules.filter((c) => c !== code) : [...f.modules, code],
    }));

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

  return (
    <div className="min-h-screen bg-gray-50 pb-24 lg:pb-0">
      <Toaster position="top-right" />
      <DashboardHeader />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Planes</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Precio mensual y módulos que incluye cada plan
            </p>
          </div>
          <Button onClick={() => open("new")} className="rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-bold">
            <Plus size={16} className="mr-2" /> Nuevo plan
          </Button>
        </div>

        {loading && plans.length === 0 && <p className="text-sm text-gray-500">Cargando…</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {plans.map((plan) => (
            <div key={plan.id}
              className={`bg-white rounded-2xl border shadow-sm p-6 flex flex-col gap-4 ${
                plan.active ? "border-gray-100" : "border-gray-200 opacity-60"
              }`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-black text-gray-900 truncate">{plan.name}</p>
                    {!plan.active && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-gray-200 text-gray-600 shrink-0">
                        Inactivo
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-gray-400">{plan.code}</p>
                </div>
                <div className="flex gap-0.5 shrink-0">
                  <Button variant="ghost" size="sm" onClick={() => open(plan)} title="Editar plan"
                    className="rounded-lg text-blue-600 hover:bg-blue-50">
                    <Pencil size={15} />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => remove(plan)} title="Eliminar plan"
                    disabled={(plan.companies ?? 0) > 0}
                    className="rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-30">
                    <Trash2 size={15} />
                  </Button>
                </div>
              </div>

              <p className="text-3xl font-black text-[hsl(209,79%,27%)] leading-none">
                {formatMoney(plan.monthlyPrice, plan.currency)}
                <span className="text-xs font-semibold text-gray-400"> /mes</span>
              </p>

              {plan.description && (
                <p className="text-xs text-gray-500 leading-relaxed">{plan.description}</p>
              )}

              <div className="flex flex-col gap-1.5">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                  {plan.modules.filter((m) => m !== "core").length} módulos incluidos
                </p>
                <div className="flex flex-wrap gap-1">
                  {plan.modules.filter((m) => m !== "core").map((code) => (
                    <span key={code} className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">
                      {MODULE_CATALOG.find((m) => m.code === code)?.name ?? code}
                    </span>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-gray-400 mt-auto pt-3 border-t border-gray-50">
                {plan.companies ?? 0} empresa(s) con este plan
              </p>
            </div>
          ))}
        </div>

        {!loading && plans.length === 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
            <p className="text-sm text-gray-500">Todavía no hay planes. Crea el primero.</p>
          </div>
        )}
      </main>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-lg p-0 gap-0 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-gray-100">
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">
              {editing === "new" ? "Nuevo plan" : "Editar plan"}
            </DialogTitle>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
              Precio y módulos incluidos
            </p>
          </div>

          <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="code" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Código</Label>
                <Input id="code" value={form.code} disabled={editing !== "new"}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                  className="h-12 rounded-xl border-gray-200 text-sm font-mono disabled:bg-gray-50" placeholder="pro" />
                {editing !== "new" && (
                  <p className="text-[10px] text-gray-400 ml-1">El código no se cambia una vez creado.</p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="name" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Nombre</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="h-12 rounded-xl border-gray-200 text-sm" placeholder="Pro" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="price" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Precio mensual</Label>
                <Input id="price" type="number" min={0} value={form.monthlyPrice}
                  onChange={(e) => setForm({ ...form, monthlyPrice: e.target.value })}
                  className="h-12 rounded-xl border-gray-200 text-sm" placeholder="189000" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="currency" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Moneda</Label>
                <Input id="currency" value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase().slice(0, 3) })}
                  className="h-12 rounded-xl border-gray-200 text-sm" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="desc" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Descripción</Label>
              <Input id="desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="h-12 rounded-xl border-gray-200 text-sm" placeholder="Para qué sirve este plan" />
            </div>

            <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-gray-200 cursor-pointer">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="accent-[hsl(209,79%,27%)]" />
              <Power size={14} className="text-gray-400" />
              <span className="text-sm font-semibold text-gray-700">Plan disponible para asignar</span>
            </label>

            <div className="flex flex-col gap-2 pt-2 border-t border-gray-100">
              <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Módulos incluidos</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {sellableModules.map((m) => {
                  const checked = form.modules.includes(m.code);
                  return (
                    <label key={m.code}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked ? "bg-blue-50 border-blue-200 text-blue-800" : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                      }`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleModule(m.code)}
                        className="accent-[hsl(209,79%,27%)]" />
                      <span className="font-semibold">{m.name}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg p-2.5 leading-relaxed">
                Quitar un módulo aquí se lo quita de inmediato a todas las empresas con este plan: dejan de ver esa
                sección y su API responde 403.
              </p>
            </div>
          </div>

          <div className="px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex gap-3">
            <Button variant="ghost" onClick={() => setEditing(null)} className="flex-1 h-12 rounded-xl font-bold text-gray-500">
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}
              className="flex-[2] h-12 rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-black disabled:opacity-50">
              {saving ? "Guardando..." : <><Check size={16} className="mr-2" />Guardar plan</>}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <MobileBottomNav />
    </div>
  );
}
