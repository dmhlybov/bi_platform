import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function SpotlightSearch({ open, onClose, dashboards = [], charts = [], onNavigate }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  if (!open) return null;

  const q = query.toLowerCase().trim();
  const matchedDashboards = dashboards
    .filter((d) => d.name.toLowerCase().includes(q))
    .slice(0, 5)
    .map((d) => ({ type: "dashboard", id: d.id, label: d.name, sub: "Дашборд" }));
  const matchedCharts = charts
    .filter((c) => c.name.toLowerCase().includes(q))
    .slice(0, 5)
    .map((c) => ({ type: "chart", id: c.id, label: c.name, sub: "Чарт" }));
  const results = [...matchedDashboards, ...matchedCharts];

  return createPortal(
    <div className="spotlight-overlay" onClick={onClose}>
      <div className="spotlight-box" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="spotlight-input"
          placeholder="Поиск дашбордов и чартов…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
        />
        {results.length > 0 ? (
          <ul className="spotlight-results">
            {results.map((r) => (
              <li
                key={`${r.type}-${r.id}`}
                className="spotlight-item"
                onClick={() => { onNavigate(r); onClose(); }}
              >
                <span className="spotlight-item-label">{r.label}</span>
                <span className="spotlight-item-sub">{r.sub}</span>
              </li>
            ))}
          </ul>
        ) : q ? (
          <div className="spotlight-empty">Ничего не найдено</div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
