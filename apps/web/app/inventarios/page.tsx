import { redirect } from "next/navigation"

// El inventario está en su propio módulo. Esta dirección se conserva
// para no romper enlaces guardados.
export default function Page() {
  redirect("/inventario")
}
