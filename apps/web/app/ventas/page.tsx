import { redirect } from "next/navigation"

// Las facturas de venta están en el inicio. Esta dirección se conserva
// para no romper enlaces guardados.
export default function Page() {
  redirect("/")
}
