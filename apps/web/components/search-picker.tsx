"use client"

import { useId, useState } from "react"
import { FIELD } from "@/components/party-fields"

export type PickerOption = { id: string; label: string; detail?: string }

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

/** Campo para buscar y elegir de una lista larga (clientes, productos). */
export function SearchPicker({ id, value, options, onSelect, placeholder, label }: {
  id?: string; value: string; options: PickerOption[]; onSelect: (id: string) => void; placeholder: string; label?: string
}) {
  const auto = useId()
  const inputId = id ?? auto
  const [query, setQuery] = useState<string | null>(null) // null: cerrado, muestra lo elegido
  const [active, setActive] = useState(0)
  const selected = options.find((o) => o.id === value)
  const words = plain(query ?? "").split(/\s+/).filter(Boolean)
  const found = query === null ? [] : options.filter((o) => { const t = plain(`${o.label} ${o.detail ?? ""}`); return words.every((w) => t.includes(w)) }).slice(0, 40)
  const choose = (o?: PickerOption) => { if (o) { onSelect(o.id); setQuery(null) } }

  return (
    <div className="relative">
      <input
        id={inputId} role="combobox" autoComplete="off" aria-label={label} aria-expanded={query !== null} aria-controls={`${inputId}-list`}
        aria-activedescendant={found[active] ? `${inputId}-${active}` : undefined}
        className={FIELD} placeholder={placeholder}
        value={query ?? selected?.label ?? ""}
        onFocus={(e) => { setQuery(""); setActive(0); e.target.select() }}
        onBlur={() => setQuery(null)}
        onChange={(e) => { setQuery(e.target.value); setActive(0) }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setQuery((q) => q ?? ""); setActive((a) => Math.min(a + 1, found.length - 1)) }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          else if (e.key === "Enter" && query !== null) { e.preventDefault(); choose(found[active]) }
          else if (e.key === "Escape") setQuery(null)
        }}
      />
      {query !== null && (
        <ul id={`${inputId}-list`} role="listbox" className="absolute z-30 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg py-1">
          {found.map((o, i) => (
            <li
              key={o.id} id={`${inputId}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); choose(o); (document.activeElement as HTMLElement)?.blur() }}
              className={`px-3 py-2 cursor-pointer text-sm ${i === active ? "bg-blue-50" : "hover:bg-gray-50"}`}
            >
              <span className="block text-gray-900">{o.label}</span>
              {o.detail && <span className="block text-xs text-gray-600">{o.detail}</span>}
            </li>
          ))}
          {found.length === 0 && <li className="px-3 py-2 text-sm text-gray-600">No hay resultados</li>}
        </ul>
      )}
    </div>
  )
}
