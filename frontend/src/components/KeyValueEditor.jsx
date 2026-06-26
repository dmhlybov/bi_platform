import { emptyKeyValue } from "../constants.js";

export function KeyValueEditor({
  label,
  items,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
}) {
  const updateItem = (index, field, value) => {
    const next = items.map((item, idx) =>
      idx === index ? { ...item, [field]: value } : item
    );
    onChange(next);
  };

  const addItem = () => {
    onChange([...items, { ...emptyKeyValue }]);
  };

  const removeItem = (index) => {
    const next = items.filter((_, idx) => idx !== index);
    onChange(next.length ? next : [{ ...emptyKeyValue }]);
  };

  return (
    <div className="form-field kv-block">
      {label && <span className="form-field-label">{label}</span>}
      {items.map((item, index) => (
        <div key={`kv-${index}`} className="kv-row">
          <input
            type="text"
            className="form-field-input kv-input"
            placeholder={keyPlaceholder}
            value={item.key}
            onChange={(event) => updateItem(index, "key", event.target.value)}
          />
          <input
            type="text"
            className="form-field-input kv-input"
            placeholder={valuePlaceholder}
            value={item.value}
            onChange={(event) => updateItem(index, "value", event.target.value)}
          />
          <button type="button" className="btn btn-ghost kv-remove" onClick={() => removeItem(index)}>
            Удалить
          </button>
        </div>
      ))}
      <div className="kv-actions">
        <button type="button" className="btn btn-ghost" onClick={addItem}>
          Добавить
        </button>
      </div>
    </div>
  );
}
