export function Snackbar({ items, onDismiss }) {
  if (!items.length) return null;
  return (
    <div className="snackbar-container" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          className={`snackbar snackbar--${item.type || "info"}`}
          role="alert"
        >
          <span className="snackbar-message">{item.message}</span>
          <button type="button" className="snackbar-close" onClick={() => onDismiss(item.id)} aria-label="Закрыть">✕</button>
        </div>
      ))}
    </div>
  );
}
