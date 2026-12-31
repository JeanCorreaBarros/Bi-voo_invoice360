"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { AlertCircle, CheckCircle2, KeyRound, MailCheck } from "lucide-react"
import { FIELD, LABEL } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { useBranding } from "@/lib/branding-context"
import { getTenantSlug } from "@/lib/tenant"

const PRIMARY = "w-full h-11 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"

/** Sin la sesión que haya abierta: esto lo usa quien no puede entrar. */
async function send(path: string, body: Record<string, string>) {
  const slug = getTenantSlug()
  let res: Response
  try {
    res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}auth/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(slug ? { "x-tenant-slug": slug } : {}) }, body: JSON.stringify(body),
    })
  } catch { throw new Error("No hubo conexión. Revisa tu internet e intenta de nuevo") }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.message ?? "No se pudo completar. Intenta de nuevo")
  return data
}
const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")

export default function RecoverPage() {
  const branding = useBranding()
  // El enlace del correo trae la llave después de «#». Sin ella, se pide el enlace.
  const [token, setToken] = useState<string | null>(null)
  useEffect(() => {
    const read = () => setToken(window.location.hash.slice(1))
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  return (
    <main className="min-h-screen bg-[hsl(217,60%,97%)] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 sm:p-8 space-y-5">
        <p className="text-sm font-semibold text-[hsl(209,79%,35%)]">{branding.name}</p>
        {token === null ? <p className="text-sm text-gray-500">Cargando...</p> : token ? <NewPassword key={token} token={token} onAgain={() => { window.location.hash = "" }} /> : <AskLink />}
        <p className="text-sm text-center"><Link href="/" className="font-semibold text-[hsl(209,79%,35%)] hover:underline">Volver al ingreso</Link></p>
      </div>
    </main>
  )
}

function AskLink() {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try { await send("forgot-password", { email }); setSent(true) } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  if (sent) return (
    <div role="status" className="space-y-3 text-sm text-gray-700">
      <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><MailCheck className="h-5 w-5 text-emerald-700 shrink-0" /> Revisa tu correo</h1>
      <p>Si <b className="break-words">{email}</b> tiene una cuenta, en unos minutos te llega un enlace para escribir una contraseña nueva. Sirve una sola vez y vence en 1 hora.</p>
      <p>¿No llegó? Mira en correo no deseado. También puedes pedirle al administrador de tu empresa que te la cambie en Usuarios.</p>
    </div>
  )
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><KeyRound className="h-5 w-5 text-gray-400 shrink-0" /> Recuperar la contraseña</h1>
        <p className="mt-1 text-sm text-gray-600">Escribe el correo con el que entras y te enviamos un enlace para cambiarla.</p>
      </div>
      <div>
        <label htmlFor="recover-email" className={LABEL}>Correo</label>
        <input id="recover-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="tu@correo.com" />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Enviando..." : "Enviarme el enlace"}</Button>
    </form>
  )
}

function NewPassword({ token, onAgain }: { token: string; onAgain: () => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [repeat, setRepeat] = useState("")
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    send("reset-password/check", { token }).then((r) => { setEmail(r.data.email); setState("ready") }).catch((err) => { setError(message(err)); setState("invalid") })
  }, [token])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== repeat) { setError("Las dos contraseñas no son iguales"); return }
    setBusy(true); setError("")
    try { await send("reset-password", { token, password }); setState("done") } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }

  if (state === "checking") return <p className="text-sm text-gray-500">Revisando el enlace...</p>
  if (state === "invalid") return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><AlertCircle className="h-5 w-5 text-red-600 shrink-0" /> No se pudo abrir el enlace</h1>
      <p role="alert" className="text-sm text-gray-700">{error}</p>
      <Button type="button" className={PRIMARY} onClick={onAgain}>Pedir otro enlace</Button>
    </div>
  )
  if (state === "done") return (
    <div role="status" className="space-y-3">
      <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" /> Contraseña cambiada</h1>
      <p className="text-sm text-gray-700">Ya puedes entrar con <b className="break-words">{email}</b> y tu contraseña nueva.</p>
    </div>
  )
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><KeyRound className="h-5 w-5 text-gray-400 shrink-0" /> Escribe tu contraseña nueva</h1>
        <p className="mt-1 text-sm text-gray-600 break-words">Para {email}</p>
      </div>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div>
        <label htmlFor="new-password" className={LABEL}>Contraseña nueva</label>
        <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} />
        <p className="mt-1 text-xs text-gray-500">Mínimo 8 caracteres.</p>
      </div>
      <div>
        <label htmlFor="new-password-2" className={LABEL}>Escríbela otra vez</label>
        <input id="new-password-2" type="password" required autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={FIELD} />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Guardando..." : "Cambiar contraseña"}</Button>
    </form>
  )
}
