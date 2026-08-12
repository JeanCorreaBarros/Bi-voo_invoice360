"use client"

import { useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { useAuth } from "@/lib/auth-context"
import {
  Plus, Pencil, ShieldCheck, Power, Eye, EyeOff, Mail, User as UserIcon, Lock,
  Users2, KeyRound, Trash2, Lock as LockIcon,
} from "lucide-react"

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"

interface PlatformRole {
  id: string
  code: string
  name: string
  description?: string | null
  permissions: string[]
  system: boolean
  usersCount?: number
}

interface PlatformPermission {
  code: string
  name: string
  description?: string
  group: string
}

interface PlatformUser {
  id: string
  name: string
  email: string
  active: boolean
  createdAt: string
  roleId?: string | null
  role?: { id: string; code: string; name: string } | null
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" })
}

/**
 * Cuentas que administran la plataforma.
 *
 * No son usuarios de ninguna empresa: viven en la BD de control-plane y
 * entran por el dominio raíz. Los usuarios de cada empresa se crean dentro de
 * la empresa, en su propio subdominio, y nunca aparecen aquí.
 */
export function PlatformUsers() {
  const { user } = useAuth()
  const authorized = Boolean(user?.permissions?.includes("platform.users.manage"))

  const [tab, setTab] = useState<"cuentas" | "roles">("cuentas")

  const [users, setUsers] = useState<PlatformUser[]>([])
  const [roles, setRoles] = useState<PlatformRole[]>([])
  const [allPermissions, setAllPermissions] = useState<PlatformPermission[]>([])
  const [loading, setLoading] = useState(false)

  const [editing, setEditing] = useState<PlatformUser | "new" | null>(null)
  const [saving, setSaving] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: "", email: "", password: "", roleId: "" })

  const [editingRole, setEditingRole] = useState<PlatformRole | "new" | null>(null)
  const [savingRole, setSavingRole] = useState(false)
  const [roleForm, setRoleForm] = useState({ code: "", name: "", description: "", permissions: [] as string[] })

  const getToken = () => {
    try { return sessionStorage.getItem("token") } catch { return null }
  }

  const authHeaders = () => {
    const token = getToken()
    return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  }

  const load = async () => {
    setLoading(true)
    try {
      const [usersRes, rolesRes, permsRes] = await Promise.all([
        fetch(`${apiBase}admin/platform-users`, { headers: authHeaders() }),
        fetch(`${apiBase}admin/platform-roles`, { headers: authHeaders() }),
        fetch(`${apiBase}admin/platform-permissions`, { headers: authHeaders() }),
      ])
      if (usersRes.ok) setUsers((await usersRes.json()).data ?? [])
      if (rolesRes.ok) setRoles((await rolesRes.json()).data ?? [])
      if (permsRes.ok) setAllPermissions((await permsRes.json()).data ?? [])
    } catch {
      toast.error("No se pudo cargar la información")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { if (authorized) load() }, [authorized])

  const permissionGroups = useMemo(() => {
    const groups: Record<string, PlatformPermission[]> = {}
    for (const perm of allPermissions) {
      groups[perm.group] = groups[perm.group] || []
      groups[perm.group].push(perm)
    }
    return groups
  }, [allPermissions])

  const roleName = (roleId?: string | null) => roles.find((r) => r.id === roleId)?.name

  const open = (target: PlatformUser | "new") => {
    setEditing(target)
    setShowPassword(false)
    setForm(target === "new"
      ? { name: "", email: "", password: "", roleId: roles.find((r) => r.code === "soporte")?.id || "" }
      : { name: target.name, email: target.email, password: "", roleId: target.roleId || "" })
  }

  const save = async () => {
    const isNew = editing === "new"

    if (!form.name || !form.email || (isNew && !form.password)) {
      toast.error("Nombre, correo y contraseña son obligatorios")
      return
    }

    setSaving(true)
    try {
      const res = await fetch(`${apiBase}admin/platform-users${isNew ? "" : `/${(editing as PlatformUser).id}`}`, {
        method: isNew ? "POST" : "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          roleId: form.roleId || null,
          // Al editar, contraseña vacía = no cambiarla.
          ...(form.password ? { password: form.password } : {}),
        }),
      })

      const data = await res.json()
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo guardar"); return }

      toast.success(isNew ? "Cuenta creada" : "Cuenta actualizada")
      setEditing(null)
      await load()
    } catch {
      toast.error("No se pudo guardar")
    } finally {
      setSaving(false)
    }
  }

  const openRole = (target: PlatformRole | "new") => {
    setEditingRole(target)
    setRoleForm(target === "new"
      ? { code: "", name: "", description: "", permissions: [] }
      : { code: target.code, name: target.name, description: target.description || "", permissions: target.permissions })
  }

  const togglePermission = (code: string) => {
    setRoleForm((f) => ({
      ...f,
      permissions: f.permissions.includes(code) ? f.permissions.filter((p) => p !== code) : [...f.permissions, code],
    }))
  }

  const saveRole = async () => {
    const isNew = editingRole === "new"

    if (!roleForm.name || (isNew && !roleForm.code)) {
      toast.error("Nombre (y código, si es nuevo) son obligatorios")
      return
    }

    setSavingRole(true)
    try {
      const res = await fetch(`${apiBase}admin/platform-roles${isNew ? "" : `/${(editingRole as PlatformRole).id}`}`, {
        method: isNew ? "POST" : "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          ...(isNew ? { code: roleForm.code } : {}),
          name: roleForm.name,
          description: roleForm.description,
          permissions: roleForm.permissions,
        }),
      })

      const data = await res.json()
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo guardar el rol"); return }

      toast.success(isNew ? "Rol creado" : "Rol actualizado")
      setEditingRole(null)
      await load()
    } catch {
      toast.error("No se pudo guardar el rol")
    } finally {
      setSavingRole(false)
    }
  }

  const deleteRole = async (role: PlatformRole) => {
    if (!window.confirm(`¿Eliminar el rol "${role.name}"?`)) return
    try {
      const res = await fetch(`${apiBase}admin/platform-roles/${role.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo eliminar el rol"); return }
      toast.success("Rol eliminado")
      await load()
    } catch {
      toast.error("No se pudo eliminar el rol")
    }
  }

  const toggleActive = async (target: PlatformUser) => {
    try {
      const token = getToken()
      const res = await fetch(`${apiBase}admin/platform-users/${target.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ active: !target.active }),
      })

      const data = await res.json()
      if (!res.ok || !data.ok) { toast.error(data.message || "No se pudo cambiar el estado"); return }

      toast.success(target.active ? "Cuenta desactivada" : "Cuenta activada")
      await load()
    } catch {
      toast.error("No se pudo cambiar el estado")
    }
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-gray-50 pb-24 lg:pb-0">
        <DashboardHeader />
        <main className="max-w-[1100px] mx-auto px-4 sm:px-6 py-20 text-center">
          <LockIcon className="h-10 w-10 text-gray-200 mx-auto mb-3" />
          <p className="text-sm text-gray-500 max-w-sm mx-auto">
            Esta sección es exclusiva para cuentas con el permiso de administrar cuentas y roles.
          </p>
        </main>
        <MobileBottomNav />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-24 lg:pb-0">
      <DashboardHeader />

      <main className="max-w-[1100px] mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Cuentas de plataforma</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Quién puede administrar Bi360: empresas, planes y soporte
            </p>
          </div>
          <Button
            onClick={() => (tab === "cuentas" ? open("new") : openRole("new"))}
            className="rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-bold"
          >
            <Plus size={16} className="mr-2" /> {tab === "cuentas" ? "Nueva cuenta" : "Nuevo rol"}
          </Button>
        </div>

        <div className="flex items-center gap-1 mb-6 bg-gray-100 rounded-xl p-1 w-fit">
          <button
            type="button"
            onClick={() => setTab("cuentas")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
              tab === "cuentas" ? "bg-white text-[hsl(209,79%,27%)] shadow-sm" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            <Users2 size={15} /> Cuentas
          </button>
          <button
            type="button"
            onClick={() => setTab("roles")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
              tab === "roles" ? "bg-white text-[hsl(209,79%,27%)] shadow-sm" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            <KeyRound size={15} /> Roles y permisos
          </button>
        </div>

        {tab === "cuentas" ? (
          <>
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 mb-6">
              <p className="text-xs text-gray-600 leading-relaxed">
                Estas cuentas entran por el dominio raíz y no pertenecen a ninguna empresa.
                Los usuarios de cada empresa se crean dentro de ella, desde su propia URL de acceso,
                y no se listan aquí.
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead className="bg-gray-50/80 border-b border-gray-100">
                    <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                      <th className="px-5 py-2.5">Nombre</th>
                      <th className="px-5 py-2.5">Correo</th>
                      <th className="px-5 py-2.5">Rol</th>
                      <th className="px-5 py-2.5">Estado</th>
                      <th className="px-5 py-2.5">Creada</th>
                      <th className="px-5 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-[hsl(209,79%,27%)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                              {u.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-gray-900 truncate">{u.name}</p>
                              {u.id === user?.id && (
                                <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wide">Tu cuenta</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-sm text-gray-600">{u.email}</td>
                        <td className="px-5 py-3.5">
                          {u.role ? (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                              {u.role.name}
                            </span>
                          ) : (
                            <span className="text-[11px] text-gray-400">Sin rol</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                            u.active ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-500"
                          }`}>
                            {u.active ? "Activa" : "Inactiva"}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-sm text-gray-500 tabular-nums whitespace-nowrap">
                          {formatDate(u.createdAt)}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1 justify-end">
                            <Button variant="ghost" size="sm" onClick={() => open(u)} title="Editar cuenta"
                              className="rounded-lg text-blue-600 hover:bg-blue-50">
                              <Pencil size={15} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleActive(u)}
                              disabled={u.id === user?.id}
                              title={u.id === user?.id ? "No puedes desactivar tu propia cuenta" : (u.active ? "Desactivar" : "Activar")}
                              className={`rounded-lg disabled:opacity-30 ${
                                u.active ? "text-gray-500 hover:bg-red-50 hover:text-red-600" : "text-gray-400 hover:bg-green-50 hover:text-green-600"
                              }`}
                            >
                              <Power size={15} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {!loading && users.length === 0 && (
                <div className="py-14 text-center">
                  <ShieldCheck className="h-10 w-10 text-gray-200 mx-auto mb-3" />
                  <p className="text-sm text-gray-500">No hay cuentas de plataforma.</p>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {roles.map((role) => (
              <div key={role.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div>
                    <p className="text-sm font-black text-gray-900">{role.name}</p>
                    {role.description && <p className="text-xs text-gray-500 mt-0.5">{role.description}</p>}
                  </div>
                  {role.system && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">
                      Sistema
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 mb-3">
                  {role.permissions.length} permiso(s) · {role.usersCount ?? 0} cuenta(s)
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => openRole(role)}
                    className="rounded-lg text-blue-600 hover:bg-blue-50">
                    <Pencil size={14} className="mr-1.5" /> Editar
                  </Button>
                  {!role.system && (
                    <Button variant="ghost" size="sm" onClick={() => deleteRole(role)}
                      className="rounded-lg text-red-500 hover:bg-red-50">
                      <Trash2 size={14} className="mr-1.5" /> Eliminar
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-md p-0 gap-0 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-gray-100">
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">
              {editing === "new" ? "Nueva cuenta de plataforma" : "Editar cuenta"}
            </DialogTitle>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
              Acceso de administración
            </p>
          </div>

          <div className="px-6 py-5 space-y-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pu-name" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Nombre</Label>
              <div className="relative">
                <UserIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <Input id="pu-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="h-12 pl-11 rounded-xl border-gray-200 text-sm" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pu-email" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Correo</Label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <Input id="pu-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="h-12 pl-11 rounded-xl border-gray-200 text-sm" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pu-role" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Rol</Label>
              <select
                id="pu-role"
                value={form.roleId}
                onChange={(e) => setForm({ ...form, roleId: e.target.value })}
                className="h-12 px-3.5 rounded-xl border border-gray-200 text-sm bg-white"
              >
                <option value="">Sin rol (sin acceso al panel)</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pu-pass" className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">
                {editing === "new" ? "Contraseña" : "Contraseña (opcional, para cambiarla)"}
              </Label>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <Input id="pu-pass" type={showPassword ? "text" : "password"} value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="h-12 pl-11 pr-11 rounded-xl border-gray-200 text-sm" />
                <button type="button" onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[11px] text-gray-500 ml-1">Mínimo 8 caracteres.</p>
            </div>
          </div>

          <div className="px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex gap-3">
            <Button variant="ghost" onClick={() => setEditing(null)} className="flex-1 h-12 rounded-xl font-bold text-gray-500">
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}
              className="flex-[2] h-12 rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-black disabled:opacity-50">
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingRole} onOpenChange={(o) => !o && setEditingRole(null)}>
        <DialogContent className="max-w-lg p-0 gap-0 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-gray-100">
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">
              {editingRole === "new" ? "Nuevo rol" : `Editar rol${editingRole ? `: ${editingRole.name}` : ""}`}
            </DialogTitle>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
              Permisos de plataforma
            </p>
          </div>

          <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
            {editingRole !== "new" && editingRole?.code === "admin" ? (
              <p className="text-xs text-gray-500 bg-gray-50 rounded-xl p-3">
                El rol Administrador siempre tiene todos los permisos disponibles y se actualiza solo
                cuando se agrega uno nuevo. No se puede editar.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Nombre</Label>
                    <Input value={roleForm.name} onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                      className="h-11 rounded-xl border-gray-200 text-sm" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Código</Label>
                    <Input value={roleForm.code} disabled={editingRole !== "new"}
                      onChange={(e) => setRoleForm({ ...roleForm, code: e.target.value.toLowerCase().replace(/\s+/g, "-") })}
                      className="h-11 rounded-xl border-gray-200 text-sm disabled:bg-gray-50 disabled:text-gray-400" />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Descripción</Label>
                  <Input value={roleForm.description} onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                    className="h-11 rounded-xl border-gray-200 text-sm" />
                </div>

                <div className="space-y-3">
                  {Object.entries(permissionGroups).map(([group, perms]) => (
                    <div key={group}>
                      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">{group}</p>
                      <div className="space-y-1.5">
                        {perms.map((perm) => (
                          <label key={perm.code} className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-gray-50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={roleForm.permissions.includes(perm.code)}
                              onChange={() => togglePermission(perm.code)}
                              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-[hsl(209,79%,27%)]"
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-gray-800">{perm.name}</span>
                              {perm.description && <span className="block text-xs text-gray-500">{perm.description}</span>}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex gap-3">
            <Button variant="ghost" onClick={() => setEditingRole(null)} className="flex-1 h-12 rounded-xl font-bold text-gray-500">
              Cancelar
            </Button>
            {!(editingRole !== "new" && editingRole?.code === "admin") && (
              <Button onClick={saveRole} disabled={savingRole}
                className="flex-[2] h-12 rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] font-black disabled:opacity-50">
                {savingRole ? "Guardando..." : "Guardar"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <MobileBottomNav />
    </div>
  )
}
