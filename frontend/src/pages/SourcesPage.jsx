/**
 * Страница «Источники данных»: список и создание/редактирование источника.
 */
import { useState, useEffect } from "react";
import { SkeletonGrid } from "../components/SkeletonCard.jsx";
import { Pagination } from "../components/Pagination.jsx";
import TagBadge from "../components/TagBadge.jsx";
import TagSelector from "../components/TagSelector.jsx";

const PAGE_SIZE = 20;

const DB_SOURCE_TYPES = ["postgres", "mysql", "mssql", "clickhouse"];

const DB_PORT_PLACEHOLDERS = {
  postgres: "5432",
  mysql: "3306",
  mssql: "1433",
  clickhouse: "8123",
};

const SRC_TYPE_LABELS = {
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mssql: "MS SQL Server",
  clickhouse: "ClickHouse",
  api: "API",
  excel: "Excel",
};

const SRC_TYPE_ICONS = {
  postgres: "🐘",
  mysql: "🐬",
  mssql: "🗄️",
  clickhouse: "⚡",
  api: "🌐",
  excel: "📊",
};

const SRC_TYPE_BADGE = {
  postgres: "badge--info",
  mysql: "badge--warning",
  mssql: "badge--default",
  clickhouse: "badge--accent",
  api: "badge--default",
  excel: "badge--warning",
};

const SRC_FILTER_TYPES = [
  { value: "", label: "Все" },
  { value: "postgres", label: "🐘 PostgreSQL" },
  { value: "mysql", label: "🐬 MySQL" },
  { value: "mssql", label: "🗄️ MS SQL" },
  { value: "clickhouse", label: "⚡ ClickHouse" },
  { value: "api", label: "🌐 API" },
  { value: "excel", label: "📊 Excel" },
];

function FormField({ label, hint, children }) {
  return (
    <div className="ch-field">
      <label className="ch-field-label">{label}</label>
      {hint && <span className="ch-field-hint">{hint}</span>}
      {children}
    </div>
  );
}

export function SourcesPage({ ctx }) {
  const {
    sourcesTab,
    setSourcesTab,
    sourcesTypeFilter,
    setSourcesTypeFilter,
    filteredSources,
    sourceForm,
    setSourceForm,
    startEditSource,
    resetSourceForm,
    submitSourceForm,
    deleteDataSource,
    testDataSource,
    sourcesLoading,
    sourcesError,
    loadSources: retrySources,
    token,
  } = ctx;

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tagFilter, setTagFilter] = useState(null);

  const handleCreate = () => { resetSourceForm(); setSourcesTab("create"); };
  const handleBack = () => { resetSourceForm(); setSourcesTab("list"); };

  const filteredByType = filteredSources;
  const filteredByTag = tagFilter
    ? filteredByType.filter((s) => (s.tags || []).some((t) => t.id === tagFilter.id))
    : filteredByType;
  const filteredBySearch = search.trim()
    ? filteredByTag.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()))
    : filteredByTag;

  const totalPages = Math.max(1, Math.ceil(filteredBySearch.length / PAGE_SIZE));
  const visibleSources = filteredBySearch.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [search, sourcesTypeFilter, tagFilter]);

  if (sourcesTab === "create") {
    return (
      <div className="ch-form-page">
        <div className="ch-form-back-row">
          <button type="button" className="btn-ghost" onClick={handleBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}>
              <polyline points="15 18 9 12 15 6"/>
            </svg>
            Список
          </button>
          <h2 className="ch-form-title">
            {sourceForm.mode === "edit" ? "Редактировать источник" : "Новый источник данных"}
          </h2>
        </div>

        <div className="card ch-form-panel src-form-card">
          <form onSubmit={submitSourceForm} style={{ display: "flex", flexDirection: "column", gap: "var(--space-xl)" }}>

            {/* Секция 1: Основное */}
            <div className="ch-section">
              <div className="ch-section-label">1 — Основное</div>
              <FormField label="Название">
                <input
                  className="input"
                  name="name"
                  placeholder="CRM Database"
                  value={sourceForm.name}
                  onChange={(e) => setSourceForm((p) => ({ ...p, name: e.target.value }))}
                />
              </FormField>
              <FormField label="Тип источника">
                <select
                  className="select"
                  name="source_type"
                  value={sourceForm.type}
                  disabled={sourceForm.mode === "edit"}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSourceForm((p) => ({
                      ...p,
                      type: next,
                      port: DB_PORT_PLACEHOLDERS[next] || "",
                    }));
                  }}
                >
                  <option value="postgres">🐘 PostgreSQL</option>
                  <option value="mysql">🐬 MySQL</option>
                  <option value="mssql">🗄️ MS SQL Server</option>
                  <option value="clickhouse">⚡ ClickHouse</option>
                  <option value="api">🌐 API</option>
                  <option value="excel">📊 Excel</option>
                </select>
              </FormField>
            </div>

            {/* Секция 2: Параметры подключения */}
            <div className="ch-section">
              <div className="ch-section-divider" />
              <div className="ch-section-label">2 — Подключение</div>

              {/* DB типы */}
              {DB_SOURCE_TYPES.includes(sourceForm.type) && (
                <>
                  <div className="src-db-grid">
                    <FormField label="Хост">
                      <input
                        className="input"
                        name="host"
                        placeholder="db.company.local"
                        value={sourceForm.host}
                        onChange={(e) => setSourceForm((p) => ({ ...p, host: e.target.value }))}
                      />
                    </FormField>
                    <FormField label="Порт">
                      <input
                        className="input"
                        name="port"
                        placeholder={DB_PORT_PLACEHOLDERS[sourceForm.type]}
                        value={sourceForm.port}
                        onChange={(e) => setSourceForm((p) => ({ ...p, port: e.target.value }))}
                      />
                    </FormField>
                  </div>
                  <FormField label="База данных">
                    <input
                      className="input"
                      name="database"
                      placeholder={sourceForm.type === "clickhouse" ? "default" : "crm"}
                      value={sourceForm.database}
                      onChange={(e) => setSourceForm((p) => ({ ...p, database: e.target.value }))}
                    />
                  </FormField>
                  <div className="src-db-grid">
                    <FormField label="Пользователь">
                      <input
                        className="input"
                        name="user"
                        placeholder={sourceForm.type === "clickhouse" ? "default" : "bi_user"}
                        value={sourceForm.user}
                        onChange={(e) => setSourceForm((p) => ({ ...p, user: e.target.value }))}
                      />
                    </FormField>
                    <FormField label={sourceForm.mode === "edit" ? "Пароль (оставьте пустым, чтобы не менять)" : "Пароль"}>
                      <input
                        className="input"
                        name="password"
                        type="password"
                        placeholder="••••••••"
                        value={sourceForm.password}
                        onChange={(e) => setSourceForm((p) => ({ ...p, password: e.target.value }))}
                      />
                    </FormField>
                  </div>
                </>
              )}

              {/* API */}
              {sourceForm.type === "api" && (
                <>
                  <FormField label="Базовый URL">
                    <input
                      className="input"
                      name="base_url"
                      placeholder="https://api.example.com"
                      value={sourceForm.baseUrl}
                      onChange={(e) => setSourceForm((p) => ({ ...p, baseUrl: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="Токен авторизации (необязательно)" hint="Будет подставлен в заголовок Authorization">
                    <input
                      className="input"
                      name="api_token"
                      placeholder="Bearer eyJhbG…"
                      value={sourceForm.apiToken}
                      onChange={(e) => setSourceForm((p) => ({ ...p, apiToken: e.target.value }))}
                    />
                  </FormField>
                </>
              )}

              {/* Excel */}
              {sourceForm.type === "excel" && (
                <>
                  <div className="src-excel-hint">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"/>
                      <line x1="12" y1="8" x2="12" y2="12"/>
                      <line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    Загрузите файл .xlsx или .xls. После создания источника выберите лист при создании датасета.
                  </div>
                  <FormField label="Файл Excel">
                    <input className="input" name="file" type="file" accept=".xlsx,.xls" />
                  </FormField>
                </>
              )}
            </div>

            {/* Секция: Теги */}
            <div className="ch-section">
              <div className="ch-section-divider" />
              <div className="ch-section-label">Теги</div>
              <FormField label="Теги" hint="Для организации и фильтрации источников">
                <TagSelector
                  selectedTags={sourceForm.tags || []}
                  onChange={(tags) => setSourceForm((p) => ({ ...p, tags }))}
                  token={token}
                />
              </FormField>
            </div>

            {/* Действия */}
            <div className="ch-form-actions">
              <button type="button" className="btn-ghost" onClick={handleBack}>
                {sourceForm.mode === "edit" ? "Отмена" : "← Список"}
              </button>
              <button type="submit" className="btn-primary">
                {sourceForm.mode === "edit" ? "Сохранить" : "Создать источник"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  /* ── Список ── */
  return (
    <div className="ch-list-page">
      <div className="ch-list-header">
        <h1 className="ch-list-title">Источники данных</h1>
        <button type="button" className="btn-primary" onClick={handleCreate}>
          + Создать источник
        </button>
      </div>

      <div className="ch-filter-bar">
        {SRC_FILTER_TYPES.map((ft) => (
          <span
            key={ft.value}
            className={`badge ch-filter-badge${sourcesTypeFilter === ft.value ? " ch-filter-badge--active" : ""}`}
            onClick={() => setSourcesTypeFilter(ft.value)}
          >
            {ft.label}
          </span>
        ))}
      </div>

      {/* Фильтр по тегам (из загруженных источников) */}
      {(() => {
        const allTags = [];
        const seen = new Set();
        for (const s of filteredSources) {
          for (const t of (s.tags || [])) {
            if (!seen.has(t.id)) { seen.add(t.id); allTags.push(t); }
          }
        }
        if (!allTags.length) return null;
        return (
          <div className="tag-filter-bar" style={{ marginBottom: 8 }}>
            <span className="tag-filter-bar__label">Теги:</span>
            {allTags.map((t) => (
              <TagBadge
                key={t.id}
                tag={t}
                onClick={() => setTagFilter(tagFilter?.id === t.id ? null : t)}
                style={{ opacity: tagFilter && tagFilter.id !== t.id ? 0.4 : 1, cursor: "pointer" }}
              />
            ))}
            {tagFilter && (
              <button className="btn-ghost" style={{ fontSize: 12, padding: "2px 8px" }} onClick={() => setTagFilter(null)}>
                × Сбросить
              </button>
            )}
          </div>
        );
      })()}

      <input
        className="input ch-search-input"
        type="search"
        placeholder="Поиск по названию…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {sourcesLoading ? (
        <SkeletonGrid count={4} height="110px" />
      ) : sourcesError ? (
        <div className="ch-empty">
          <div className="ch-empty-icon">⚠️</div>
          <div className="ch-empty-title">Ошибка загрузки</div>
          <div className="ch-empty-sub">{sourcesError}</div>
          <button type="button" className="btn-primary" onClick={retrySources}>Повторить</button>
        </div>
      ) : visibleSources.length > 0 ? (
        <>
        <div className="ch-grid">
          {visibleSources.map((source) => (
            <div key={source.id} className="card src-card">
              <div className="src-card-top">
                <div className="src-card-name">{source.name}</div>
                <span className={`badge ${SRC_TYPE_BADGE[source.source_type] || "badge--default"}`}>
                  {SRC_TYPE_ICONS[source.source_type]} {SRC_TYPE_LABELS[source.source_type] || source.source_type}
                </span>
              </div>
              {(source.tags || []).length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                  {source.tags.map((t) => (
                    <TagBadge key={t.id} tag={t} size="sm" onClick={() => setTagFilter(tagFilter?.id === t.id ? null : t)} />
                  ))}
                </div>
              )}
              <div className="src-card-status">
                <span className="badge badge--success">✓ Активен</span>
                {source.created_by && (
                  <span className="src-card-meta">
                    {source.created_by.full_name || source.created_by.email}
                  </span>
                )}
              </div>
              <div className="src-card-actions">
                <button
                  type="button"
                  className="btn-ghost ch-icon-btn"
                  data-tooltip="Проверить подключение"
                  onClick={() => testDataSource(source.id)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                    <polyline points="22 4 12 14.01 9 11.01"/>
                  </svg>
                </button>
                <button
                  type="button"
                  className="btn-ghost ch-icon-btn"
                  data-tooltip="Редактировать"
                  onClick={() => { startEditSource(source); setSourcesTab("create"); }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </button>
                <button
                  type="button"
                  className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                  data-tooltip="Удалить"
                  onClick={() => deleteDataSource(source.id)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                    <path d="M10 11v6M14 11v6"/>
                    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
        <Pagination
          page={page}
          totalPages={totalPages}
          onPrev={() => setPage((p) => p - 1)}
          onNext={() => setPage((p) => p + 1)}
        />
        </>
      ) : (
        <div className="ch-empty">
          <div className="ch-empty-icon">🔌</div>
          <div className="ch-empty-title">
            {sourcesTypeFilter ? "Нет источников этого типа" : "Нет источников данных"}
          </div>
          <div className="ch-empty-sub">
            {sourcesTypeFilter
              ? "Выберите другой фильтр или создайте новый источник"
              : "Подключите базу данных, API или Excel-файл"}
          </div>
          {!sourcesTypeFilter && (
            <button type="button" className="btn-primary" onClick={handleCreate}>
              + Создать источник
            </button>
          )}
        </div>
      )}
    </div>
  );
}
