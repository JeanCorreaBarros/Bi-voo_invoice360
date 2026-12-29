"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { BookOpen, Search, MapPin, KeyRound, Info, ArrowLeft, ArrowRight, ExternalLink } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { useAuth } from "@/lib/auth-context"
import type { NavUser } from "@/lib/nav-access"
import { canOpen as canOpenScreen } from "@/lib/screens"
import { MANUAL, type Topic } from "./content"

const ALL_TOPICS = MANUAL.flatMap((s) => s.topics)

const normalize = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
// Se busca por comienzo de palabra: "iva" no debe encontrar "activa".
const plain = (t: Topic) =>
  " " + normalize([t.title, t.where, t.intro, ...(t.steps ?? []), ...(t.notes ?? [])].join(" ")).replace(/[^a-z0-9]+/g, " ")
const INDEX = new Map(ALL_TOPICS.map((t) => [t.id, plain(t)]))

function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((part, i) => (i % 2 ? <strong key={i} className="font-semibold text-gray-900">{part}</strong> : part))}
    </>
  )
}

export default function ManualPage() {
  const user = useAuth().user as NavUser | null
  // Sin sesión se lee todo menos los temas internos.
  const sections = useMemo(
    () => MANUAL.map((s) => ({ ...s, topics: s.topics.filter((t) => user || !t.internal) })).filter((s) => s.topics.length > 0),
    [user],
  )
  const topics = sections.flatMap((s) => s.topics.map((t) => ({ ...t, section: s.title })))
  const [topicId, setTopicId] = useState(ALL_TOPICS[0].id)
  const [search, setSearch] = useState("")
  const indexRef = useRef<HTMLElement>(null)

  // El tema va en la dirección (#crear-factura) para poder compartirlo.
  useEffect(() => {
    const read = () => {
      const id = window.location.hash.slice(1)
      if (ALL_TOPICS.some((t) => t.id === id)) setTopicId(id)
    }
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  // Deja a la vista en el índice el tema abierto, sin mover la página.
  useEffect(() => {
    const box = indexRef.current
    const item = box?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!box || !item) return
    const top = item.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (top < 0 || top > box.clientHeight - item.offsetHeight) box.scrollTop += top - box.clientHeight / 2
  }, [topicId, search])

  const open = (id: string) => {
    setTopicId(id)
    setSearch("")
    window.history.pushState(null, "", `#${id}`)
    window.scrollTo({ top: 0 })
  }

  const words = normalize(search).split(/[^a-z0-9]+/).filter(Boolean)
  const visible = useMemo(
    () => sections
      .map((s) => ({ ...s, topics: s.topics.filter((t) => words.every((w) => INDEX.get(t.id)!.includes(` ${w}`))) }))
      .filter((s) => s.topics.length > 0),
    [search, sections], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const found = topics.findIndex((t) => t.id === topicId)
  const position = Math.max(0, found)
  const topic = topics[position]
  const previous = topics[position - 1]
  const next = topics[position + 1]

  const outOfPlan = Boolean(topic.module && user?.modules && !user.modules.includes(topic.module))
  const canOpen = user && topic.href && !outOfPlan && canOpenScreen(topic.href, user)

  const list = (
    <nav aria-label="Temas del manual" className="space-y-4">
      {visible.length === 0 && (
        <p className="text-sm text-gray-500">No hay temas con «{search}». Prueba con otra palabra.</p>
      )}
      {visible.map((s) => (
        <div key={s.id}>
          <h2 className="px-3 mb-1 text-xs font-bold text-gray-500">{s.title}</h2>
          {s.topics.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => open(t.id)}
              aria-current={t.id === topic.id ? "page" : undefined}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                t.id === topic.id ? "bg-[hsl(209,79%,35%)] text-white font-semibold" : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              {t.title}
            </button>
          ))}
        </div>
      ))}
    </nav>
  )

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {user ? <DashboardHeader /> : (
        <header className="sticky top-0 z-30 h-14 px-4 md:px-6 flex items-center justify-between bg-white border-b border-gray-100">
          <span className="font-bold text-[hsl(209,79%,27%)]">Bi360</span>
          <Link href="/" className="inline-flex items-center h-9 px-4 rounded-xl bg-[hsl(209,79%,35%)] text-white text-sm font-semibold hover:bg-[hsl(209,79%,30%)]">
            Iniciar sesión
          </Link>
        </header>
      )}

      <main className="flex-1 w-full max-w-6xl mx-auto p-4 md:p-6 lg:p-8 pb-24 lg:pb-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-gray-400" /> Manual de Bi360
            </h1>
            <p className="text-sm text-gray-500">Cómo hacer cada tarea, paso a paso. Las imágenes son de una empresa de ejemplo.</p>
          </div>
          {user && <Link href="/ayuda" className="text-sm font-semibold text-[hsl(209,79%,35%)] hover:underline">
            ¿No encuentras algo? Escribe a soporte
          </Link>}
        </div>

        {found < 0 && (
          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
            Ese tema es solo para usuarios. <Link href="/" className="font-semibold underline">Inicia sesión</Link> para leerlo.
          </p>
        )}

        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar en el manual"
            placeholder="Buscar: anular factura, decimales, cerrar caja..."
            className="w-full h-11 pl-10 pr-4 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[hsl(209,79%,35%)] outline-none text-sm"
          />
        </div>

        {/* En celular la lista completa taparía el tema: se elige en un desplegable */}
        <div className="lg:hidden">
          {search.trim() ? (
            <div className="bg-white border border-gray-100 rounded-2xl p-3">{list}</div>
          ) : (
            <select
              value={topic.id}
              onChange={(e) => open(e.target.value)}
              aria-label="Elegir tema"
              className="w-full h-11 px-3 border border-gray-200 rounded-xl bg-white text-sm font-semibold text-gray-800"
            >
              {sections.map((s) => (
                <optgroup key={s.id} label={s.title}>
                  {s.topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </optgroup>
              ))}
            </select>
          )}
        </div>

        <div className="flex gap-6 items-start">
          <aside ref={indexRef} className="hidden lg:block w-72 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto bg-white border border-gray-100 rounded-2xl p-3">
            {list}
          </aside>

          <article className="flex-1 min-w-0 bg-white border border-gray-100 rounded-2xl p-5 md:p-8 space-y-5">
            <header className="space-y-2">
              <p className="text-xs font-semibold text-gray-500">{topic.section}</p>
              <h2 className="text-xl md:text-2xl font-bold text-gray-900">{topic.title}</h2>
              {topic.where && (
                <p className="flex items-start gap-1.5 text-sm text-gray-500">
                  <MapPin className="h-4 w-4 mt-0.5 shrink-0" /> {topic.where}
                </p>
              )}
              {topic.needs && (
                <p className="flex items-start gap-1.5 text-sm text-gray-500">
                  <KeyRound className="h-4 w-4 mt-0.5 shrink-0" /> <span>Permiso: {topic.needs}</span>
                </p>
              )}
            </header>

            <p className="text-gray-700 leading-relaxed">{topic.intro}</p>

            {outOfPlan && (
              <p className="text-sm text-gray-600 bg-gray-50 rounded-xl px-4 py-3">Esta función no está incluida en el plan de tu empresa.</p>
            )}

            {topic.steps && (
              <ol className="space-y-3">
                {topic.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-gray-700 leading-relaxed">
                    <span className="w-6 h-6 mt-0.5 shrink-0 rounded-full bg-blue-50 text-[hsl(209,79%,35%)] text-xs font-bold flex items-center justify-center">{i + 1}</span>
                    <span className="min-w-0"><Rich text={step} /></span>
                  </li>
                ))}
              </ol>
            )}

            {topic.notes && (
              <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-900 mb-1.5">
                  <Info className="h-4 w-4" /> Ten en cuenta
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-gray-700 leading-relaxed">
                  {topic.notes.map((n, i) => <li key={i}><Rich text={n} /></li>)}
                </ul>
              </div>
            )}

            {canOpen && (
              <Link href={topic.href!} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[hsl(209,79%,35%)] text-white text-sm font-semibold hover:bg-[hsl(209,79%,30%)]">
                Ir a la pantalla <ArrowRight className="h-4 w-4" />
              </Link>
            )}

            {topic.images?.map((img) => (
              <figure key={img.src} className="space-y-1.5">
                <a href={`/manual/${img.src}.webp`} target="_blank" rel="noopener" title="Ver en grande" className="block w-fit max-w-full mx-auto">
                  <img
                    src={`/manual/${img.src}.webp`}
                    alt={img.alt}
                    loading="lazy"
                    className="max-w-full max-h-[70vh] rounded-xl border border-gray-200"
                  />
                </a>
                <figcaption className="flex items-center justify-center gap-1 text-xs text-gray-500">
                  {img.alt} <ExternalLink className="h-3 w-3" />
                </figcaption>
              </figure>
            ))}

            <footer className="flex justify-between gap-3 pt-4 border-t border-gray-100 text-sm font-semibold text-[hsl(209,79%,35%)]">
              {previous ? (
                <button type="button" onClick={() => open(previous.id)} className="flex items-center gap-1.5 text-left hover:underline">
                  <ArrowLeft className="h-4 w-4 shrink-0" /> {previous.title}
                </button>
              ) : <span />}
              {next && (
                <button type="button" onClick={() => open(next.id)} className="flex items-center gap-1.5 text-right hover:underline">
                  {next.title} <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              )}
            </footer>
          </article>
        </div>
      </main>
      {user && <MobileBottomNav />}
    </div>
  )
}
