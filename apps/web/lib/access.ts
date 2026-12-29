"use client"

import { useAuth } from "./auth-context"
import { isMasterUser, type NavUser } from "./nav-access"

export { canOpen } from "./screens"

/** `can("invoice.create")`: si el usuario tiene alguno de esos permisos. */
export function useCan() {
  const user = useAuth().user as NavUser | null
  return (...codes: string[]) => isMasterUser(user) || codes.some((c) => user?.permissions?.includes(c))
}
