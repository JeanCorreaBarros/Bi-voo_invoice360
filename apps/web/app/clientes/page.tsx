"use client";

import { useCan } from "@/lib/access"
import React, { useEffect, useMemo, useState } from "react";
import toast, { Toaster } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import {
  PlusIcon,
  SearchIcon,
  EyeIcon,
  EditIcon,
  Power,
  TrashIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  UserCircle2,
  X,
  User,
  Hash,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  AlertCircle
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DashboardHeader } from "@/components/dashboard-header";
import { CustomerDialog, type CustomerRecord } from "@/components/customer-dialog";
import { missingCustomerData, partySummary } from "@/components/party-fields";
import { formatDay } from "@/lib/dates";
import { apiJson } from "@/lib/api-client";
import type { PriceList } from "@/lib/price-list";
import { pesos, termLabel } from "@/lib/sales-documents";

type Client = CustomerRecord;

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/";

// ─── Shared field component ───────────────────────────────────────────────────
function Field({
  label,
  value,
  id,
  onChange,
  readOnly = false,
  type = "text",
  icon: Icon
}: {
  label: string;
  value: string;
  id?: string;
  type?: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  icon?: any;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1">{label}</Label>
      <div className="relative">
        {Icon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
            <Icon size={16} />
          </div>
        )}
        <Input
          id={id}
          type={type}
          value={value}
          readOnly={readOnly}
          onChange={e => onChange?.(e.target.value)}
          className={`h-12 text-sm rounded-xl border-gray-200 transition-all ${Icon ? 'pl-11' : 'px-4'} ${readOnly
              ? "bg-gray-50/50 cursor-not-allowed text-gray-500 border-dashed"
              : "bg-white focus:ring-2 focus:ring-[hsl(209,79%,27%)] focus:border-transparent shadow-sm"
            }`}
        />
      </div>
    </div>
  );
}

function MissingData({ cliente }: { cliente: Client }) {
  const missing = missingCustomerData(cliente);
  if (!missing.length) return null;
  return <span className="mt-1 block text-xs font-medium text-amber-700">Falta: {missing.join(", ")}</span>;
}

/** Lista de precios, plazo, cupo y lo que debe hoy. */
function SalesTerms({ cliente }: { cliente: Client }) {
  const [lists, setLists] = useState<PriceList[]>([]);
  const [credit, setCredit] = useState<{ balance: number; overdue: number; available: number | null } | null>(null);
  useEffect(() => {
    apiJson("price-lists").then(r => setLists(r.data)).catch(() => {});
    apiJson(`customers/credit?id=${cliente.id}`).then(r => setCredit(r.data)).catch(() => {});
  }, [cliente.id]);
  const list = lists.find(l => l.id === cliente.priceListId);
  const rows: [string, string][] = [
    ["Lista de precios", list ? list.name + (list.active ? "" : " (desactivada: paga el precio general)") : "Precio general"],
    ["Plazo para pagar", cliente.creditDays == null ? "Se elige en cada venta" : termLabel(cliente.creditDays)],
    ["Cupo de crédito", cliente.creditLimit == null ? "Sin cupo definido" : pesos(cliente.creditLimit)],
    ...(credit ? [["Debe hoy", pesos(credit.balance)], ["Vencido", pesos(credit.overdue)]] as [string, string][] : []),
    ...(credit?.available != null ? [["Cupo disponible", pesos(credit.available)]] as [string, string][] : []),
    ...(cliente.noReminders ? [["Recordatorios de cobro", "No recibe"]] as [string, string][] : []),
  ];
  return (
    <div className="md:col-span-2 text-sm">
      <p className="font-bold text-gray-900">Condiciones de venta</p>
      <dl className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-gray-600">{k}</dt><dd className="font-medium text-gray-900 text-right">{v}</dd></div>)}
      </dl>
    </div>
  );
}

// ─── Client Card (mobile) ─────────────────────────────────────────────────────
function ClientCard({ cliente, onView, onEdit, onToggle }: {
  cliente: Client;
  onView: () => void; onEdit: () => void; onToggle: () => void;
}) {
  const can = useCan()
  const initials = cliente.name.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase();
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-3"
    >
      {/* Top row */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-blue-950 flex items-center justify-center shrink-0">
          <span className="text-white text-sm font-bold">{initials || "?"}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900 truncate text-sm">{cliente.name}</p>
          <p className="text-xs text-gray-500 truncate">Documento: {cliente.nit || "—"}</p>
          <MissingData cliente={cliente} />
        </div>
        <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full font-medium ${cliente.active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
          {cliente.active ? "Activo" : "Inactivo"}
        </span>
      </div>

      {/* Info grid */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <div>
          <span className="text-gray-400">Correo</span>
          <p className="text-gray-700 truncate">{cliente.email || "—"}</p>
        </div>
        <div>
          <span className="text-gray-400">Teléfono</span>
          <p className="text-gray-700">{cliente.phone || "—"}</p>
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-gray-100">
        <button onClick={onView} className="flex flex-col items-center gap-1 py-2 rounded-xl hover:bg-blue-50 transition-colors text-blue-600">
          <EyeIcon className="h-4 w-4" />
          <span className="text-[10px] font-medium">Ver</span>
        </button>
        {can("customer.manage") && <button onClick={onEdit} className="flex flex-col items-center gap-1 py-2 rounded-xl hover:bg-amber-50 transition-colors text-amber-600">
          <EditIcon className="h-4 w-4" />
          <span className="text-[10px] font-medium">Editar</span>
        </button>}
        <button onClick={onToggle} className={`flex flex-col items-center gap-1 py-2 rounded-xl transition-colors ${cliente.active ? "hover:bg-red-50 text-green-600 hover:text-red-500" : "hover:bg-green-50 text-gray-400 hover:text-green-600"}`}>
          <Power className="h-4 w-4" />
          <span className="text-[10px] font-medium">{cliente.active ? "Desact." : "Activar"}</span>
        </button>
      </div>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function ClientesPage() {
  const can = useCan()
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  const [selectedCliente, setSelectedCliente] = useState<Client | null>(null);
  const [isDeleteClientOpen, setIsDeleteClientOpen] = useState(false);
  const [isViewClientOpen, setIsViewClientOpen] = useState(false);
  // undefined: cerrado · null: cliente nuevo · cliente: edición
  const [form, setForm] = useState<Client | null | undefined>(undefined);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  // Clientes que se están completando uno tras otro.
  const [queue, setQueue] = useState<Client[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  // Se llega con un nombre ya buscado, como desde Información Exógena.
  useEffect(() => { setSearchTerm(new URLSearchParams(window.location.search).get("buscar") ?? "") }, []);

  const getToken = () => { try { return sessionStorage.getItem("token") } catch { return null } };
  const normalizeText = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const incomplete = useMemo(() => clients.filter(c => missingCustomerData(c).length > 0), [clients]);
  const showIncomplete = onlyIncomplete && incomplete.length > 0;

  const filteredClients = (showIncomplete ? incomplete : clients).filter(c => {
    const s = normalizeText(searchTerm);
    return [c.name, c.nit, c.email, c.phone].some(f => normalizeText(f ?? "").includes(s));
  });

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / itemsPerPage));
  const paginatedClientes = filteredClients.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const fetchClients = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}customers`, {
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) return;
      const data = await res.json();
      const arr: any[] = Array.isArray(data) ? data : data?.data ?? [];
      setClients(arr);
    } catch (err) { console.error(err) }
    finally { setLoading(false) }
  };

  useEffect(() => {
    fetchClients();
    if (new URLSearchParams(window.location.search).has("completar")) setOnlyIncomplete(true);
  }, []);
  const lastPage = Math.max(1, Math.ceil(filteredClients.length / itemsPerPage));
  useEffect(() => { if (currentPage > lastPage) setCurrentPage(lastPage) }, [currentPage, lastPage]);

  const next = () => { setForm(queue[0]); setQueue(queue.slice(1)); };

  const handleSaved = (saved: Client) => {
    setClients(prev => form
      ? prev.map(c => (c.id === saved.id ? saved : c))
      : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name, "es")));
    if (!form) { setSearchTerm(""); setCurrentPage(1); }
    toast.success(form ? "Cliente actualizado" : "Cliente creado");
    next();
  };

  const handleEliminar = async () => {
    if (!selectedCliente) return;
    try {
      const token = getToken();
      const res = await fetch(`${apiBase}customers/${selectedCliente.id}`, {
        method: "DELETE",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) { toast.error("Error al eliminar"); return; }
      await fetchClients();
      setIsDeleteClientOpen(false);
      setSelectedCliente(null);
      toast.success("Cliente eliminado");
    } catch { toast.error("Error al eliminar") }
  };

  const handleToggleClientStatus = async (cliente: Client) => {
    try {
      const token = getToken();
      const endpoint = cliente.active ? "deactivate" : "activate";
      const res = await fetch(`${apiBase}customers/${cliente.id}/${endpoint}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) { toast.error("Error al cambiar estado"); return; }
      await fetchClients();
      toast.success(`Cliente ${cliente.active ? "desactivado" : "activado"}`);
    } catch { toast.error("Error al cambiar estado") }
  };

  const formatDate = (iso?: string) => formatDay(iso, { day: "2-digit", month: "short", year: "numeric" });

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />

      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 lg:pb-8">
        <div className="max-w-6xl mx-auto space-y-5">

          {/* ── Page header ── */}
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Clientes</h1>
            {can("customer.manage") && <Button
              onClick={() => { setQueue([]); setForm(null); }}
              className="h-10 bg-blue-950 hover:bg-blue-800 text-white flex items-center gap-2 text-sm px-4 rounded-xl"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Nuevo Cliente</span>
              <span className="sm:hidden">Nuevo</span>
            </Button>}
          </div>

          {/* ── Search ── */}
          <div className="relative">
            <SearchIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar por nombre, NIT, email o teléfono..."
              value={searchTerm}
              onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              className="w-full h-11 bg-white pl-10 pr-4 border border-gray-200 rounded-xl shadow-sm focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm"
            />
          </div>

          {incomplete.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <p className="flex-1 text-sm text-amber-900">
                <b>{incomplete.length === 1 ? "A 1 cliente le faltan datos" : `A ${incomplete.length} clientes les faltan datos`}</b> que la DIAN exige: sin ellos no se les puede enviar la factura electrónica.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="h-10 bg-white" aria-pressed={showIncomplete} onClick={() => { setOnlyIncomplete(!showIncomplete); setCurrentPage(1); }}>
                  {showIncomplete ? "Ver todos" : "Ver cuáles son"}
                </Button>
                {can("customer.manage") && (
                  <Button className="h-10 bg-amber-700 hover:bg-amber-800 text-white" onClick={() => { setForm(incomplete[0]); setQueue(incomplete.slice(1)); }}>
                    Completar uno por uno
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* ── Content ── */}
          {loading ? (
            <div className="py-16 text-center text-gray-400 text-sm">Cargando clientes...</div>
          ) : filteredClients.length === 0 ? (
            <div className="py-16 text-center">
              <UserCircle2 className="h-12 w-12 text-gray-200 mx-auto mb-3" />
              <p className="text-gray-400 text-sm">{searchTerm ? "Sin resultados para tu búsqueda" : "No hay clientes registrados"}</p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-100">
                      {["Nombre", "NIT", "Correo", "Teléfono", "Estado", "Acciones"].map(h => (
                        <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {paginatedClientes.map(cliente => (
                      <motion.tr key={cliente.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="hover:bg-gray-50 transition-colors">
                        <td className="px-5 py-4 text-sm font-medium text-gray-900">{cliente.name}<MissingData cliente={cliente} /></td>
                        <td className="px-5 py-4 text-sm text-gray-500">{cliente.nit}</td>
                        <td className="px-5 py-4 text-sm text-gray-500">{cliente.email}</td>
                        <td className="px-5 py-4 text-sm text-gray-500">{cliente.phone}</td>
                        <td className="px-5 py-4">
                          <span className={`text-xs px-2 py-1 rounded-full font-medium ${cliente.active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                            {cliente.active ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" className="text-blue-600 hover:bg-blue-50 rounded-lg" onClick={() => { setSelectedCliente(cliente); setIsViewClientOpen(true); }}>
                              <EyeIcon className="h-4 w-4" />
                            </Button>
                            {can("customer.manage") && <Button variant="ghost" size="sm" className="text-amber-600 hover:bg-amber-50 rounded-lg" onClick={() => { setQueue([]); setForm(cliente); }}>
                              <EditIcon className="h-4 w-4" />
                            </Button>}
                            <Button variant="ghost" size="sm" className={`rounded-lg ${cliente.active ? "text-green-600 hover:bg-red-50 hover:text-red-500" : "text-gray-400 hover:bg-green-50 hover:text-green-600"}`} onClick={() => handleToggleClientStatus(cliente)}>
                              <Power className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {paginatedClientes.map(cliente => (
                  <ClientCard
                    key={cliente.id}
                    cliente={cliente}
                    onView={() => { setSelectedCliente(cliente); setIsViewClientOpen(true); }}
                    onEdit={() => { setQueue([]); setForm(cliente); }}
                    onToggle={() => handleToggleClientStatus(cliente)}
                  />
                ))}
              </div>

              {/* Pagination */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-gray-500 text-center sm:text-left">
                  Mostrando {(currentPage - 1) * itemsPerPage + 1}–{Math.min(currentPage * itemsPerPage, filteredClients.length)} de {filteredClients.length} clientes
                </p>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => setCurrentPage(p => Math.max(p - 1, 1))} disabled={currentPage === 1} className="p-2 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors">
                    <ChevronLeftIcon className="h-4 w-4" />
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                    <button key={page} onClick={() => setCurrentPage(page)}
                      className={`min-w-[32px] h-8 px-2 rounded-lg text-sm font-medium transition-colors ${currentPage === page ? "bg-blue-950 text-white" : "hover:bg-gray-100 text-gray-600"}`}>
                      {page}
                    </button>
                  ))}
                  <button onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))} disabled={currentPage === totalPages} className="p-2 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors">
                    <ChevronRightIcon className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
      <MobileBottomNav />

      <CustomerDialog
        open={form !== undefined}
        customer={form}
        remaining={queue.length}
        onSkip={next}
        onClose={() => { setQueue([]); setForm(undefined); }}
        onSaved={handleSaved}
      />

      {/* ── Delete Modal ── */}
      <Dialog open={isDeleteClientOpen} onOpenChange={setIsDeleteClientOpen}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-md rounded-[2.5rem] p-8 text-center border-none shadow-2xl">
          <div className="flex flex-col items-center gap-5">
            <div className="w-20 h-20 rounded-full bg-red-50 flex items-center justify-center text-red-500 animate-pulse">
              <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
                <TrashIcon size={32} />
              </div>
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black text-gray-900">¿Eliminar cliente?</h2>
              <p className="text-sm text-gray-500 leading-relaxed px-4">
                Esta acción eliminará permanentemente a <span className="font-bold text-gray-900">{selectedCliente?.name}</span>. Todos sus registros asociados podrían verse afectados.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-3 mt-8">
            <Button
              onClick={handleEliminar}
              variant="destructive"
              className="w-full h-12 bg-red-600 hover:bg-red-700 text-white font-black rounded-2xl shadow-lg shadow-red-200 transition-all active:scale-[0.98]"
            >
              Sí, eliminar definitivamente
            </Button>
            <Button
              variant="ghost"
              onClick={() => setIsDeleteClientOpen(false)}
              className="w-full h-12 rounded-2xl font-bold text-gray-500 hover:bg-gray-100 transition-all"
            >
              No eliminar, conservar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── View Modal ── */}
      <Dialog open={isViewClientOpen} onOpenChange={setIsViewClientOpen}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-xl max-h-[94dvh] overflow-hidden rounded-3xl p-0 border-none shadow-2xl flex flex-col">
          <div className="px-6 py-5 bg-[hsl(209,79%,27%,0.02)] border-b border-gray-100 flex items-center justify-between">
            <div>
              <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">Detalle del Cliente</DialogTitle>
              <p className="text-[11px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Ficha de información</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-6 space-y-8 scrollbar-hide">
            {selectedCliente ? (
              <div className="space-y-6">
                {/* Visual Banner */}
                <div className="flex items-center gap-4 p-5 bg-gradient-to-br from-[hsl(209,79%,27%,0.05)] to-[hsl(209,79%,40%,0.02)] rounded-2xl border border-[hsl(209,79%,27%,0.1)] relative overflow-hidden group">
                  <div className="absolute right-0 top-0 opacity-[0.03] translate-x-1/4 -translate-y-1/4 group-hover:scale-110 transition-transform duration-700">
                    <UserCircle2 size={120} />
                  </div>
                  <div className="w-14 h-14 rounded-full bg-[hsl(209,79%,27%)] flex items-center justify-center shrink-0 shadow-lg">
                    <span className="text-white text-xl font-black">
                      {selectedCliente.name.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-gray-900 text-lg leading-tight truncate">{selectedCliente.name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${selectedCliente.active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
                        }`}>
                        {selectedCliente.active ? "Cuenta Activa" : "Cuenta Inactiva"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="NIT / RUT" value={selectedCliente.nit ?? ""} icon={ShieldCheck} readOnly />
                  <Field label="Teléfono Fijo / Móvil" value={selectedCliente.phone ?? ""} icon={Phone} readOnly />
                  <div className="md:col-span-2">
                    <Field label="Correo Electrónico Principal" value={selectedCliente.email ?? ""} icon={Mail} readOnly />
                  </div>
                  <div className="md:col-span-2">
                    <Field label="Dirección Registrada" value={selectedCliente.address || "No especificada"} icon={MapPin} readOnly />
                  </div>
                  <div className="md:col-span-2 text-sm">
                    <p className="font-bold text-gray-900">Datos para factura electrónica</p>
                    <p className="text-gray-600 mt-0.5">{partySummary(selectedCliente) || "Todavía sin llenar"}</p>
                  </div>
                  <SalesTerms cliente={selectedCliente} />
                  {selectedCliente.createdAt && (
                    <div className="md:col-span-2">
                      <Field label="Cliente desde" value={formatDate(selectedCliente.createdAt)} icon={Hash} readOnly />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-20 text-center space-y-3">
                <AlertCircle className="h-12 w-12 text-gray-200 mx-auto" />
                <p className="text-gray-400 text-sm font-medium">No se ha seleccionado ningún cliente.</p>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-gray-50/80 backdrop-blur-md border-t border-gray-100">
            <Button
              variant="outline"
              onClick={() => setIsViewClientOpen(false)}
              className="w-full h-12 rounded-xl border-gray-200 font-bold text-gray-700 hover:bg-gray-100 transition-all shadow-sm"
            >
              Cerrar Detalle
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}