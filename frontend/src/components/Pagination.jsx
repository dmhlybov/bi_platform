/**
 * Простая фронтенд-пагинация.
 * Props:
 *   page        — текущая страница (1-based)
 *   totalPages  — всего страниц
 *   onPrev      — колбэк «назад»
 *   onNext      — колбэк «вперёд»
 */
export function Pagination({ page, totalPages, onPrev, onNext }) {
  if (totalPages <= 1) return null;
  return (
    <div className="pagination">
      <button
        type="button"
        className="btn-ghost pagination-btn"
        onClick={onPrev}
        disabled={page <= 1}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6"/>
        </svg>
        Пред
      </button>
      <span className="pagination-info">
        {page} / {totalPages}
      </span>
      <button
        type="button"
        className="btn-ghost pagination-btn"
        onClick={onNext}
        disabled={page >= totalPages}
      >
        След
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      </button>
    </div>
  );
}
