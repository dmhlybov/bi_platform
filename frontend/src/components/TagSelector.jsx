import React, { useState, useEffect, useRef, useCallback } from "react";
import { fetchTags, createTag } from "../api/index.js";
import TagBadge from "./TagBadge.jsx";

const TAG_COLORS = [
  "#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6",
  "#EC4899", "#14B8A6", "#F97316", "#6366F1", "#84CC16",
];

function pickColor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

export default function TagSelector({ selectedTags = [], onChange, token, placeholder = "Добавить тег..." }) {
  const [allTags, setAllTags] = useState([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);

  const loadTags = useCallback(async () => {
    try {
      const data = await fetchTags(token, query);
      setAllTags(data || []);
    } catch {
      // ignore
    }
  }, [token, query]);

  useEffect(() => {
    if (open) {
      loadTags();
    }
  }, [open, query, loadTags]);

  useEffect(() => {
    function handleClick(e) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target) &&
        inputRef.current &&
        !inputRef.current.contains(e.target)
      ) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const selectedIds = new Set(selectedTags.map((t) => t.id));

  const filtered = allTags.filter(
    (t) => !selectedIds.has(t.id) && t.name.toLowerCase().includes(query.toLowerCase())
  );

  const canCreate =
    query.trim().length > 0 &&
    !allTags.some((t) => t.name.toLowerCase() === query.trim().toLowerCase());

  async function handleSelect(tag) {
    onChange([...selectedTags, tag]);
    setQuery("");
    inputRef.current?.focus();
  }

  async function handleCreate() {
    if (!canCreate) return;
    setLoading(true);
    try {
      const newTag = await createTag(
        { name: query.trim(), color: pickColor(query.trim()) },
        token
      );
      onChange([...selectedTags, newTag]);
      setQuery("");
      inputRef.current?.focus();
    } catch {
      // ignore duplicate race
    } finally {
      setLoading(false);
    }
  }

  function handleRemove(tag) {
    onChange(selectedTags.filter((t) => t.id !== tag.id));
  }

  function handleKeyDown(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (filtered.length > 0) {
        handleSelect(filtered[0]);
      } else if (canCreate) {
        handleCreate();
      }
    }
    if (e.key === "Backspace" && query === "" && selectedTags.length > 0) {
      handleRemove(selectedTags[selectedTags.length - 1]);
    }
    if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div className="tag-selector">
      <div
        className="tag-selector__input-row"
        onClick={() => {
          inputRef.current?.focus();
          setOpen(true);
        }}
      >
        {selectedTags.map((tag) => (
          <TagBadge key={tag.id} tag={tag} onRemove={handleRemove} size="sm" />
        ))}
        <input
          ref={inputRef}
          className="tag-selector__input"
          value={query}
          placeholder={selectedTags.length === 0 ? placeholder : ""}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />
      </div>

      {open && (filtered.length > 0 || canCreate) && (
        <div className="tag-selector__dropdown" ref={dropdownRef}>
          {filtered.map((tag) => (
            <div
              key={tag.id}
              className="tag-selector__option"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect(tag);
              }}
            >
              <TagBadge tag={tag} size="sm" />
            </div>
          ))}
          {canCreate && (
            <div
              className="tag-selector__option tag-selector__option--create"
              onMouseDown={(e) => {
                e.preventDefault();
                handleCreate();
              }}
            >
              {loading ? "Создание..." : `+ Создать «${query.trim()}»`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
