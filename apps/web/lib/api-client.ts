const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"

/** Petición a la API con la sesión actual. Si falla, el error trae el mensaje de la API. */
export async function api(path: string, options: RequestInit = {}) {
  let token: string | null = null
  try { token = sessionStorage.getItem("token") } catch { /* almacenamiento bloqueado */ }
  const isJson = typeof options.body === "string"
  const res = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(isJson ? { "Content-Type": "application/json" } : {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw Object.assign(new Error(body?.message || "No se pudo completar la operación"), { body })
  }
  return res
}
export const apiJson = async (path: string, options?: RequestInit) => (await api(path, options)).json()
