"use client";

import React, { useEffect, useState } from "react";
import toast, { Toaster } from "react-hot-toast";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { DashboardHeader } from "@/components/dashboard-header";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { buildTenantUrl, getRootDomain, slugifySubdomain, suggestSubdomain } from "@/lib/tenant";
import {
  PlusIcon,
  Building2,
  Power,
  ShieldAlert,
  Mail,
  User,
  Lock,
  Globe,
  Check,
  X as XIcon,
  Eye,
  EyeOff,
  Hash,
  Pencil,
  Phone,
} from "lucide-react";

type Company = {
  id: string;
  businessName: string;
  tradeName?: string | null;
  slug: string;
  appName?: string | null;
  nit: string;
  dv?: string | null;
  email?: string | null;
  phone?: string | null;
  active: boolean;
  isDemo?: boolean;
  createdAt: string;
  billingCycle?: "MONTHLY" | "ANNUAL";
  plan?: { id: string; name: string; monthlyPrice: number; currency: string } | null;
};

type Plan = {
  id: string;
  name: string;
  monthlyPrice: number;
  currency: string;
  active: boolean;
};

function formatMoney(value: number, currency = "COP"): string {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/";

// Dígito de verificación de NIT (DIAN, módulo 11).
function calcularDV(nitRaw: string): string {
  const nit = nitRaw.replace(/\D/g, "");
  if (!nit) return "";
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const digitos = nit.split("").reverse();
  let suma = 0;
  for (let i = 0; i < digitos.length && i < pesos.length; i++) {
    suma += parseInt(digitos[i], 10) * pesos[i];
  }
  const residuo = suma % 11;
  const dv = residuo > 1 ? 11 - residuo : residuo;
  return String(dv);
}

function Field({
  label,
  value,
  id,
  onChange,
  type = "text",
  icon: Icon,
}: {
  label: string;
  value: string;
  id?: string;
  type?: string;
  onChange: (v: string) => void;
  icon?: any;
}) {
  // Los campos de contraseña traen su propio botón de ver/ocultar: aquí se
  // escriben credenciales para otra persona y hay que poder revisarlas.
  const isPassword = type === "password";
  const [revealed, setRevealed] = useState(false);

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">
        {label}
      </Label>
      <div className="relative">
        {Icon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
            <Icon size={16} />
          </div>
        )}
        <Input
          id={id}
          type={isPassword && revealed ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`h-12 text-sm text-gray-900 rounded-xl border-gray-200 bg-white shadow-sm focus:ring-2 focus:ring-blue-900 focus:border-blue-900 ${Icon ? "pl-11" : "px-4"} ${isPassword ? "pr-11" : ""}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? "Ocultar contraseña" : "Mostrar contraseña"}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
          >
            {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
    </div>
  );
}

export default function EmpresasAdminPage() {
  const router = useRouter();
  const { logout } = useAuth();
  const [authorized, setAuthorized] = useState<boolean | null>(null);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);

  const emptyForm = {
    businessName: "",
    nit: "",
    dv: "",
    tradeName: "",
    email: "",
    phone: "",
    sells: "BOTH",
    slug: "",
    appName: "",
    planId: "",
    billingCycle: "MONTHLY",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
    isDemo: false,
  };
  const [form, setForm] = useState(emptyForm);

  // Mientras nadie toque la URL a mano, se deriva de la razón social. Al
  // primer cambio manual deja de seguirla: cambiar el slug de una empresa ya
  // creada invalida la dirección que sus usuarios tienen guardada.
  // Avance del alta, reportado por el backend paso a paso. null = no hay alta
  // en curso.
  const [progress, setProgress] = useState<{ step: number; totalSteps: number; label: string } | null>(null);

  const [slugTouched, setSlugTouched] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{ available: boolean; reason: string | null } | null>(null);

  useEffect(() => {
    if (slugTouched || editingId) return;
    setForm((prev) => ({ ...prev, slug: suggestSubdomain(prev.businessName) }));
  }, [form.businessName, slugTouched, editingId]);

  // Consulta de disponibilidad con respiro, para no pegarle a la API en cada tecla.
  useEffect(() => {
    if (!form.slug) {
      setSlugCheck(null);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const token = getToken();
        const params = new URLSearchParams({ slug: form.slug });
        if (editingId) params.set("companyId", editingId);

        const res = await fetch(`${apiBase}companies/slug-check?${params}`, {
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        });
        if (!res.ok) return;

        const { data } = await res.json();
        setSlugCheck({ available: data.available, reason: data.reason });
      } catch {
        setSlugCheck(null);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [form.slug, editingId]);

  const getToken = () => {
    try {
      return sessionStorage.getItem("token");
    } catch {
      return null;
    }
  };

  // Gate: solo usuarios con el permiso company.manage (SUPER_ADMIN)
  useEffect(() => {
    try {
      const permissions: string[] = JSON.parse(localStorage.getItem("permissions") || "[]");
      if (!permissions.includes("platform.companies.manage")) {
        setAuthorized(false);
        return;
      }
      setAuthorized(true);
    } catch {
      setAuthorized(false);
    }
  }, []);

  const fetchCompanies = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}companies`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) return;
      const data = await res.json();
      setCompanies(data?.data ?? []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Planes disponibles, para poder asignar uno al crear la empresa.
  const fetchPlans = async () => {
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}admin/plans`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) return;
      const { data } = await res.json();
      setPlans((data ?? []).filter((p: Plan) => p.active));
    } catch (err) {
      console.error("Error fetching plans:", err);
    }
  };

  useEffect(() => {
    if (authorized) {
      fetchCompanies();
      fetchPlans();
    }
  }, [authorized]);

  const fetchCompanyAdmin = async (companyId: string) => {
    setLoadingAdmin(true);
    setEditingAdminId(null);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}companies/${companyId}/admin`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) return;
      const { data: admin } = await res.json();
      if (admin) {
        setEditingAdminId(admin.id);
        setForm((prev) => ({ ...prev, adminName: admin.name || "", adminEmail: admin.email || "" }));
      }
    } catch (err) {
      console.error("Error fetching admin:", err);
    } finally {
      setLoadingAdmin(false);
    }
  };

  /**
   * POST del alta leyendo la respuesta SSE paso a paso. Devuelve null si todo
   * salió bien, o el mensaje de error a mostrar.
   */
  const createCompanyStreaming = async (payload: any, token: string | null): Promise<string | null> => {
    setProgress({ step: 0, totalSteps: payload.isDemo ? 10 : 9, label: "Iniciando…" });

    const res = await fetch(`${apiBase}companies?stream=1`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    // Errores previos al flujo (401, 403, validación) siguen siendo JSON.
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => null);
      return data?.message || "Error al crear la empresa";
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let failure: string | null = null;
    let completed = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Los eventos SSE se separan por línea en blanco; el último trozo puede
      // llegar partido, así que se deja en el buffer hasta que cierre.
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";

      for (const chunk of chunks) {
        const line = chunk.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;

        try {
          const event = JSON.parse(line.slice(6));
          if (event.type === "progress") {
            setProgress({ step: event.step, totalSteps: event.totalSteps, label: event.label });
          } else if (event.type === "done") {
            completed = true;
          } else if (event.type === "error") {
            failure = event.message;
          }
        } catch { /* trozo ilegible: se ignora, el resultado manda */ }
      }
    }

    if (failure) return failure;
    // Flujo cortado a medias (red caída, servidor reiniciado): no se puede
    // afirmar que la empresa quedó creada.
    if (!completed) return "Se perdió la conexión durante la creación. Revisa el listado antes de reintentar.";
    return null;
  };

  const handleSave = async () => {
    if (!form.businessName || !form.nit) {
      toast.error("Razón social y NIT son obligatorios");
      return;
    }
    
    if (!editingId && (!form.adminName || !form.adminEmail || !form.adminPassword)) {
      toast.error("Completa los datos del administrador");
      return;
    }

    if (!form.slug) {
      toast.error("La empresa necesita una URL de acceso");
      return;
    }

    if (slugCheck && !slugCheck.available) {
      toast.error(slugCheck.reason || "La URL de acceso no está disponible");
      return;
    }

    setSaving(true);
    try {
      const token = getToken();
      
      const payload = editingId
        ? {
            businessName: form.businessName,
            nit: form.nit,
            dv: form.dv || undefined,
            tradeName: form.tradeName || undefined,
            email: form.email || undefined,
            phone: form.phone || undefined,
            sells: form.sells,
            slug: form.slug,
            appName: form.appName,
          }
        : {
            company: {
              businessName: form.businessName,
              nit: form.nit,
              dv: form.dv || undefined,
              tradeName: form.tradeName || undefined,
              email: form.email || undefined,
              phone: form.phone || undefined,
              sells: form.sells,
              slug: form.slug,
              appName: form.appName || undefined,
              planId: form.planId || undefined,
              billingCycle: form.billingCycle,
            },
            admin: {
              name: form.adminName,
              email: form.adminEmail,
              password: form.adminPassword,
            },
            isDemo: form.isDemo,
          };

      if (!editingId) {
        // El alta provisiona una BD entera: se sigue por streaming para poder
        // mostrar en qué paso va, en vez de un spinner ciego de un minuto.
        const error = await createCompanyStreaming(payload, token);
        if (error) {
          toast.error(error);
          return;
        }
      } else {
        const res = await fetch(`${apiBase}companies/${editingId}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload),
        });

        const data = await res.json();

        if (!res.ok || !data.ok) {
          toast.error(data.message || "Error al actualizar la empresa");
          return;
        }
      }

      // Si estamos editando la empresa y llenaron los datos del admin
      if (editingId && (form.adminName || form.adminEmail || form.adminPassword)) {
        const adminPayload: any = {};
        if (form.adminName) adminPayload.name = form.adminName;
        if (form.adminEmail) adminPayload.email = form.adminEmail;
        if (form.adminPassword) adminPayload.password = form.adminPassword;

        try {
          await fetch(`${apiBase}companies/${editingId}/admin`, {
            method: editingAdminId ? "PUT" : "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(adminPayload),
          });
        } catch { /* ignorar error de admin */ }
      }

      toast.success(editingId ? "Empresa actualizada correctamente" : "Empresa creada correctamente");
      setIsModalOpen(false);
      setEditingId(null);
      setEditingAdminId(null);
      setForm(emptyForm); setSlugTouched(false); setSlugCheck(null);
      await fetchCompanies();
    } catch {
      toast.error(editingId ? "Error al actualizar la empresa" : "Error al crear la empresa");
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const handleToggle = async (company: Company) => {
    try {
      const token = getToken();
      const endpoint = company.active ? "" : "/activate";
      const method = company.active ? "DELETE" : "PATCH";

      const res = await fetch(`${apiBase}companies/${company.id}${endpoint}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });

      if (!res.ok) {
        toast.error("Error al cambiar el estado");
        return;
      }

      await fetchCompanies();
      toast.success(`Empresa ${company.active ? "desactivada" : "activada"}`);
    } catch {
      toast.error("Error al cambiar el estado");
    }
  };

  // El listado solo trae los campos de registro (businessName, nit, dbName, active);
  // los datos fiscales/branding (dv, tradeName, email, phone) viven en la BD del
  // tenant, así que hay que pedir el detalle completo al abrir el modal de edición.
  const openEditModal = async (company: Company) => {
    setEditingId(company.id);
    setEditingAdminId(null);
    setSlugTouched(true); // en edición la URL nunca se re-deriva sola
    setSlugCheck(null);
    setForm({
      ...emptyForm,
      businessName: company.businessName,
      nit: company.nit,
      slug: company.slug || "",
      appName: company.appName || "",
    });
    setIsModalOpen(true);
    fetchCompanyAdmin(company.id);

    try {
      const token = getToken();
      const res = await fetch(`${apiBase}companies/${company.id}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) return;
      const { data: full } = await res.json();
      setForm((prev) => ({
        ...prev,
        businessName: full.businessName || prev.businessName,
        nit: full.nit || prev.nit,
        dv: full.dv || calcularDV(full.nit || prev.nit),
        tradeName: full.tradeName || "",
        email: full.email || "",
        phone: full.phone || "",
        sells: full.sells || "BOTH",
        slug: full.slug || prev.slug,
        appName: full.appName || "",
      }));
    } catch (err) {
      console.error("Error fetching company detail:", err);
    }
  };

  if (authorized === null) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400 text-sm">Verificando acceso...</div>;
  }

  if (authorized === false) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center gap-4 p-6 text-center">
        <ShieldAlert className="h-12 w-12 text-red-300" />
        <h1 className="text-lg font-bold text-gray-800">Acceso restringido</h1>
        <p className="text-sm text-gray-500 max-w-sm">
          Esta sección es exclusiva para administradores de plataforma (SUPER_ADMIN).
        </p>
        <div className="flex gap-3">
          <Button onClick={() => router.push("/")} className="bg-blue-950 hover:bg-blue-800 text-white rounded-xl">
            Volver al inicio
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              logout();
              router.replace("/");
            }}
            className="rounded-xl text-gray-500 hover:bg-gray-100"
          >
            Cerrar sesión
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />

      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 lg:pb-8">
        <div className="max-w-6xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Empresas</h1>
              <p className="text-sm text-gray-500">Administra los clientes (tenants) de la plataforma</p>
            </div>
            <Button
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm); setSlugTouched(false); setSlugCheck(null);
                setIsModalOpen(true);
              }}
              className="h-10 bg-blue-950 hover:bg-blue-800 text-white flex items-center gap-2 text-sm px-4 rounded-xl"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Nueva Empresa</span>
              <span className="sm:hidden">Nueva</span>
            </Button>
          </div>

          {loading ? (
            <div className="py-16 text-center text-gray-400 text-sm">Cargando empresas...</div>
          ) : companies.length === 0 ? (
            <div className="py-16 text-center">
              <Building2 className="h-12 w-12 text-gray-200 mx-auto mb-3" />
              <p className="text-gray-400 text-sm">No hay empresas registradas todavía</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {companies.map((c) => (
                <div
                  key={c.id}
                  className={`group bg-white rounded-2xl border shadow-sm p-5 flex flex-col gap-4 transition-all hover:shadow-md ${
                    c.active ? "border-gray-100" : "border-gray-200 bg-gray-50/60"
                  }`}
                >
                  {/* Identidad */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className={`text-base font-black leading-tight ${c.active ? "text-gray-900" : "text-gray-500"}`}>
                          {c.businessName}
                        </h3>
                        {c.isDemo && (
                          <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">
                            Demo
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">NIT {c.nit}</p>
                    </div>

                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full shrink-0 ${
                      c.active ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-500"
                    }`}>
                      {c.active ? "Activa" : "Inactiva"}
                    </span>
                  </div>

                  {/* URL de acceso */}
                  {c.slug && (
                    <a
                      href={buildTenantUrl(c.slug)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 border border-gray-100 text-[11px] font-semibold text-gray-600 hover:text-blue-600 hover:border-blue-100 transition-colors truncate"
                    >
                      <Globe size={13} className="shrink-0 text-gray-400" />
                      <span className="truncate">{c.slug}.{getRootDomain()}</span>
                    </a>
                  )}

                  {/* Plan y alta */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Plan</p>
                      {c.plan ? (
                        <>
                          <p className="text-sm font-bold text-gray-900 truncate">{c.plan.name}</p>
                          <p className="text-[11px] text-gray-500 tabular-nums">
                            {formatMoney(c.plan.monthlyPrice, c.plan.currency)}/mes
                            {c.billingCycle === "ANNUAL" && <span className="text-violet-600 font-semibold"> · anual</span>}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm font-bold text-red-600">Sin plan</p>
                      )}
                    </div>

                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Creada</p>
                      <p className="text-sm font-semibold text-gray-700 tabular-nums">{formatDate(c.createdAt)}</p>
                      {c.email && <p className="text-[11px] text-gray-400 truncate">{c.email}</p>}
                    </div>
                  </div>

                  {/* Acciones */}
                  <div className="flex items-center gap-2 pt-3 mt-auto border-t border-gray-50">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="flex-1 rounded-lg text-blue-600 hover:bg-blue-50 font-semibold text-xs"
                      onClick={() => openEditModal(c)}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={`flex-1 rounded-lg font-semibold text-xs ${
                        c.active ? "text-gray-500 hover:bg-red-50 hover:text-red-600" : "text-gray-400 hover:bg-green-50 hover:text-green-600"
                      }`}
                      onClick={() => handleToggle(c)}
                    >
                      <Power className="h-3.5 w-3.5 mr-1.5" /> {c.active ? "Desactivar" : "Activar"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
      <MobileBottomNav />

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-3xl max-h-[94dvh] overflow-hidden rounded-3xl p-0 border-none shadow-2xl flex flex-col">
          <div className="px-6 py-5 bg-[hsl(209,79%,27%,0.02)] border-b border-gray-100">
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">
              {editingId ? "Editar Empresa" : "Nueva Empresa"}
            </DialogTitle>
            <p className="text-[11px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">
              {editingId ? "Actualizar datos de la empresa" : "Datos de la empresa y su primer administrador"}
            </p>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6 scrollbar-hide">
            <div className="space-y-3">
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Empresa</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="md:col-span-2">
                  <Field label="Razón Social" id="businessName" icon={Building2} value={form.businessName} onChange={(v) => setForm({ ...form, businessName: v })} />
                </div>
                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <Field
                      label="NIT"
                      id="nit"
                      icon={Hash}
                      value={form.nit}
                      onChange={(v) => {
                        const digits = v.replace(/\D/g, "");
                        setForm({ ...form, nit: digits, dv: calcularDV(digits) });
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 w-16 shrink-0">
                    <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">DV</Label>
                    <div className="h-12 rounded-xl border border-gray-200 bg-gray-50 flex items-center justify-center text-sm font-bold text-gray-700">
                      {form.dv || "—"}
                    </div>
                  </div>
                </div>
                <Field label="Nombre comercial" id="tradeName" icon={Building2} value={form.tradeName} onChange={(v) => setForm({ ...form, tradeName: v })} />
                <Field label="Correo" id="companyEmail" type="email" icon={Mail} value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
                <Field label="Teléfono" id="phone" type="tel" icon={Phone} value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sells" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">Qué vende</Label>
                  <select id="sells" value={form.sells} onChange={(e) => setForm({ ...form, sells: e.target.value })} className="h-12 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 shadow-sm">
                    <option value="BOTH">Productos y servicios</option>
                    <option value="PRODUCTS">Solo productos</option>
                    <option value="SERVICES">Solo servicios</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-gray-100">
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Acceso y marca</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Fila completa: el sufijo del dominio se lleva buena parte
                    del ancho y a media columna no queda sitio para escribir. */}
                <div className="md:col-span-2 flex flex-col gap-1.5">
                  <Label htmlFor="slug" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">
                    URL de acceso
                  </Label>
                  {/* El dominio va en su propio segmento, no flotando encima
                      del input: con una URL larga se pisaban. */}
                  <div className="flex items-stretch rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden focus-within:ring-2 focus-within:ring-blue-900 focus-within:border-blue-900">
                    <div className="pl-3.5 flex items-center text-gray-400 shrink-0">
                      <Globe size={16} />
                    </div>
                    <Input
                      id="slug"
                      value={form.slug}
                      maxLength={40}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setForm({ ...form, slug: slugifySubdomain(e.target.value) });
                      }}
                      className="h-12 flex-1 min-w-0 pl-2.5 pr-2 text-sm text-gray-900 border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                    <span className="flex items-center px-3 shrink-0 bg-gray-50 border-l border-gray-200 text-xs font-semibold text-gray-500 whitespace-nowrap">
                      .{getRootDomain()}
                    </span>
                  </div>

                  {form.slug && (
                    <p className="text-[11px] ml-1 flex items-center gap-1.5">
                      {slugCheck && !slugCheck.available ? (
                        <>
                          <XIcon size={12} className="text-red-500 shrink-0" />
                          <span className="text-red-600">{slugCheck.reason}</span>
                        </>
                      ) : (
                        <>
                          {slugCheck?.available && <Check size={12} className="text-green-600 shrink-0" />}
                          <span className="text-gray-500 break-all">{buildTenantUrl(form.slug)}</span>
                        </>
                      )}
                    </p>
                  )}

                  {editingId && (
                    <p className="text-[11px] text-orange-600 ml-1">
                      Cambiarla invalida la dirección que ya usan sus usuarios.
                    </p>
                  )}
                </div>

                <div className="md:col-span-2 flex flex-col gap-1.5">
                  <Field
                    label="Nombre de la app"
                    id="appName"
                    icon={Building2}
                    value={form.appName}
                    onChange={(v) => setForm({ ...form, appName: v })}
                  />
                  <p className="text-[11px] text-gray-500 ml-1">
                    El que ve esta empresa en su login. Vacío = Bi360.
                  </p>
                </div>
              </div>
            </div>

            {!editingId && (
              <div className="space-y-3 pt-4 border-t border-gray-100">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Suscripción</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="planId" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">
                      Plan
                    </Label>
                    <select
                      id="planId"
                      value={form.planId}
                      onChange={(e) => setForm({ ...form, planId: e.target.value })}
                      className="h-12 px-3.5 text-sm text-gray-900 rounded-xl border border-gray-200 bg-white shadow-sm focus:ring-2 focus:ring-blue-900 focus:border-blue-900"
                    >
                      <option value="">Sin plan</option>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {formatMoney(p.monthlyPrice, p.currency)}/mes
                        </option>
                      ))}
                    </select>
                    {!form.planId && (
                      <p className="text-[11px] text-red-600 ml-1">
                        Sin plan la empresa no tendrá ningún módulo activo.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="billingCycle" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">
                      Ciclo de cobro
                    </Label>
                    <select
                      id="billingCycle"
                      value={form.billingCycle}
                      onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}
                      className="h-12 px-3.5 text-sm text-gray-900 rounded-xl border border-gray-200 bg-white shadow-sm focus:ring-2 focus:ring-blue-900 focus:border-blue-900"
                    >
                      <option value="MONTHLY">Mensual</option>
                      <option value="ANNUAL">Anual</option>
                    </select>
                    <p className="text-[11px] text-gray-500 ml-1">
                      El cobro caerá cada {form.billingCycle === "ANNUAL" ? "año" : "mes"} en el aniversario de hoy.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-gray-100 relative mt-4">
              {loadingAdmin && (
                <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] z-10 flex items-center justify-center rounded-xl">
                  <span className="text-sm font-bold text-[hsl(209,79%,27%)] animate-pulse">Cargando administrador...</span>
                </div>
              )}
              {editingId && !loadingAdmin && !editingAdminId && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 p-3 rounded-xl text-sm mb-3">
                  No se encontró un administrador para esta empresa. {form.adminEmail ? '' : 'Puedes asignar uno llenando estos datos.'}
                </div>
              )}
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest pt-3">
                {editingId ? "Administrador Principal" : "Primer administrador"}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="md:col-span-2">
                  <Field label="Nombre" id="adminName" icon={User} value={form.adminName} onChange={(v) => setForm({ ...form, adminName: v })} />
                </div>
                <div className="md:col-span-2">
                  <Field label="Correo" id="adminEmail" type="email" icon={Mail} value={form.adminEmail} onChange={(v) => setForm({ ...form, adminEmail: v })} />
                </div>
                <div className="md:col-span-2">
                  <Field label={editingId ? "Contraseña (opcional, para cambiarla)" : "Contraseña"} id="adminPassword" type="password" icon={Lock} value={form.adminPassword} onChange={(v) => setForm({ ...form, adminPassword: v })} />
                </div>
              </div>
            </div>

            {/* El seed demo solo corre al provisionar: no se ofrece al editar */}
            {!editingId && (
              <div className="pt-2 border-t border-gray-100 mt-4">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest pt-3 mb-3">Tipo de empresa</p>
                <label
                  className={`flex items-start gap-3 p-4 rounded-2xl border cursor-pointer transition-colors ${
                    form.isDemo
                      ? "bg-amber-50 border-amber-200"
                      : "bg-gray-50 border-gray-200 hover:bg-gray-100"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={form.isDemo}
                    onChange={(e) => setForm({ ...form, isDemo: e.target.checked })}
                    className="w-5 h-5 rounded accent-amber-500 shrink-0 mt-0.5"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
                      Empresa demo
                      {form.isDemo && (
                        <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-200 text-amber-800">
                          Se llenará con datos
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                      Al crearla se siembra automáticamente con datos ficticios de los últimos 3 años:
                      clientes, proveedores, productos, facturas, compras, cartera, contabilidad,
                      bancos, conciliaciones, activos fijos, presupuestos, impuestos y cierres.
                      Ideal para mostrarle el sistema a un cliente sin cargar nada a mano.
                    </p>
                    {form.isDemo && (
                      <p className="text-[11px] text-amber-700 font-semibold mt-2">
                        La creación puede tardar cerca de un minuto mientras se generan los datos.
                      </p>
                    )}
                  </div>
                </label>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-gray-50/80 backdrop-blur-md border-t border-gray-100 flex flex-col gap-3">
            {progress && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-[hsl(209,79%,27%)]">{progress.label}</span>
                  <span className="text-gray-400 shrink-0 ml-3 tabular-nums">
                    {progress.step} / {progress.totalSteps}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[hsl(209,79%,27%)] transition-all duration-500 ease-out"
                    style={{ width: `${Math.round((progress.step / progress.totalSteps) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-3">
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => { setIsModalOpen(false); setForm(emptyForm); setSlugTouched(false); setSlugCheck(null); setEditingId(null); }}
                className="flex-1 h-12 rounded-xl font-bold text-gray-500 hover:bg-gray-100 transition-all disabled:opacity-50"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleSave}
                disabled={saving}
                className="flex-[2] h-12 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white font-black rounded-xl transition-all shadow-lg active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? "Guardando..." : editingId ? "Guardar Cambios" : "Crear Empresa"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
