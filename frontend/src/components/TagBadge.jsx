import React from "react";

export default function TagBadge({ tag, onRemove, onClick, size = "md" }) {
  const bg = tag.color || "#6B7280";

  const style = {
    backgroundColor: bg + "22",
    color: bg,
    borderColor: bg + "55",
    cursor: onClick ? "pointer" : "default",
    fontSize: size === "sm" ? "11px" : "12px",
    padding: size === "sm" ? "1px 7px" : "2px 10px",
  };

  return (
    <span
      className="tag-badge"
      style={style}
      onClick={onClick}
      title={tag.name}
    >
      <span
        className="tag-badge__dot"
        style={{ backgroundColor: bg }}
      />
      {tag.name}
      {onRemove && (
        <button
          className="tag-badge__remove"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(tag);
          }}
          aria-label={`Удалить тег ${tag.name}`}
        >
          ×
        </button>
      )}
    </span>
  );
}
