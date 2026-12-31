import { redirect } from "next/navigation"

// Los cobros se registran en Cartera. Esta dirección se conserva
// para no romper enlaces guardados.
export default function Page() {
  redirect("/cartera")
}
