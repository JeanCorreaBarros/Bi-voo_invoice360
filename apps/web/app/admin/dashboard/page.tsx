"use client";

import { PlatformDashboard } from "@/components/platform-dashboard";

// El panel vive en la raíz para la cuenta master (ver components/dashboard.tsx).
// Esta ruta se mantiene para no romper enlaces guardados.
export default function AdminDashboardPage() {
  return <PlatformDashboard />;
}
