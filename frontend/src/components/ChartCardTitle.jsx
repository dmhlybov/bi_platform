import { useState, useEffect } from "react";

export function ChartCardTitle({ value, onSave }) {
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState(value);
  useEffect(() => {
    setLocal(value);
  }, [value]);
  const handleBlur = () => {
    setEditing(false);
    if (String(local).trim() !== String(value).trim()) {
      onSave(String(local).trim() || value);
    }
  };
  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.target.blur();
    }
  };
  if (editing) {
    return (
      <input
        className="chart-card-title-input"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        autoFocus
        onClick={(e) => e.stopPropagation()}
      />
    );
  }
  return (
    <span
      className="chart-card-title-text"
      onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setEditing(true); } }}
      title="Нажмите, чтобы изменить название"
    >
      {value || "Без названия"}
      <span className="chart-card-title-icon" aria-hidden="true">✎</span>
    </span>
  );
}
