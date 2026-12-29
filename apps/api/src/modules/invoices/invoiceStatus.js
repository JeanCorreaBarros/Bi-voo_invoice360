/** Estado de una factura según lo que vale hoy y lo que se ha pagado. */
export function settledStatus(current, due, paid) {
  if (due <= 0 && paid <= 0) return 'CANCELLED'
  if (paid >= due) return 'PAID'
  if (paid > 0) return 'PARTIAL'
  return current === 'PAID' || current === 'PARTIAL' ? 'PENDING' : current
}
