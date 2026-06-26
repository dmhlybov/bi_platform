/**
 * Переиспользуемый диалог подтверждения опасных действий.
 * Props: open, title, detail, confirmLabel, onConfirm, onCancel
 */
import { createPortal } from "react-dom";

export function ConfirmDialog({ open, title, detail, confirmLabel = "Удалить", onConfirm, onCancel }) {
  if (!open) return null;

  return createPortal(
    <div
      className="db-modal-overlay confirm-overlay"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="card confirm-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-dialog-icon">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/>
            <line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <div className="confirm-dialog-body">
          <div className="confirm-dialog-title" id="confirm-title">{title}</div>
          {detail && <div className="confirm-dialog-detail">{detail}</div>}
        </div>
        <div className="confirm-dialog-actions">
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Отмена
          </button>
          <button type="button" className="btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
