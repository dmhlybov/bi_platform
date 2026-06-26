/**
 * Skeleton-карточка для состояния загрузки списков.
 * Props:
 *   lines   — количество строк-плейсхолдеров (default 3)
 *   height  — высота карточки (default "120px")
 */
export function SkeletonCard({ lines = 3, height = "120px" }) {
  return (
    <div className="card skeleton-card" style={{ minHeight: height }}>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="skeleton-line"
          style={{ width: i === 0 ? "60%" : i === lines - 1 ? "40%" : "85%" }}
        />
      ))}
    </div>
  );
}

/**
 * Сетка из n skeleton-карточек.
 */
export function SkeletonGrid({ count = 4, lines, height }) {
  return (
    <div className="ch-grid">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} lines={lines} height={height} />
      ))}
    </div>
  );
}
