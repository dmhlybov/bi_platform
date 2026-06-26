/**
 * Страница «Датасеты»: список и создание/редактирование датасета.
 */
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { KeyValueEditor } from "../components/KeyValueEditor.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { SkeletonGrid } from "../components/SkeletonCard.jsx";
import { Pagination } from "../components/Pagination.jsx";
import TagBadge from "../components/TagBadge.jsx";
import TagSelector from "../components/TagSelector.jsx";

const PAGE_SIZE = 20;

const DS_FILTER_TYPES = [
  { value: "", label: "Все" },
  { value: "postgres", label: "🗄️ SQL" },
  { value: "api", label: "🌐 API" },
  { value: "excel", label: "📊 Excel" },
];

const DS_TYPE_LABEL = { sql: "SQL", api: "API", excel: "Excel" };
const DS_TYPE_BADGE = { sql: "badge--info", api: "badge--default", excel: "badge--warning" };

function FormField({ label, hint, children }) {
  return (
    <div className="ch-field">
      <label className="ch-field-label">{label}</label>
      {hint && <span className="ch-field-hint">{hint}</span>}
      {children}
    </div>
  );
}

export function DatasetsPage({ ctx }) {
  const {
    datasetsTab,
    setDatasetsTab,
    datasetsSourceFilter,
    setDatasetsSourceFilter,
    filteredDatasets,
    sources,
    datasetForm,
    setDatasetForm,
    startEditDataset,
    resetDatasetForm,
    submitDatasetForm,
    deleteDataset,
    previewDataset,
    previewDatasetAdHoc,
    refreshDataset,
    exportDatasetCsv,
    useTableInSql,
    apiBodyAllowed,
    emptyKeyValue,
    selectedSource,
    sourceTables,
    datasetTypeLocked,
    excelSheets,
    datasetPreviewPopupOpen,
    datasetPreviewData,
    datasetPreviewMode,
    loadMorePreviewAdHoc,
    closeDatasetPreview,
    PREVIEW_BATCH_SIZE,
    datasetsLoading,
    datasetsError,
    loadDatasets: retryDatasets,
    token,
  } = ctx;

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tagFilter, setTagFilter] = useState(null);

  const handleCreate = () => { resetDatasetForm(); setDatasetsTab("create"); };
  const handleBack = () => { resetDatasetForm(); setDatasetsTab("list"); };

  const filteredByTag = tagFilter
    ? filteredDatasets.filter((d) => (d.tags || []).some((t) => t.id === tagFilter.id))
    : filteredDatasets;
  const visibleDatasets = search.trim()
    ? filteredByTag.filter((d) => d.name.toLowerCase().includes(search.toLowerCase()))
    : filteredByTag;

  const totalPages = Math.max(1, Math.ceil(visibleDatasets.length / PAGE_SIZE));
  const pagedDatasets = visibleDatasets.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [datasetsSourceFilter, search, tagFilter]);

  return (
    <>
      {datasetsTab === "create" ? (
        <div className="ch-form-page">
          <div className="ch-form-back-row">
            <button type="button" className="btn-ghost" onClick={handleBack}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}>
                <polyline points="15 18 9 12 15 6"/>
              </svg>
              Список
            </button>
            <h2 className="ch-form-title">
              {datasetForm.mode === "edit" ? "Редактировать датасет" : "Новый датасет"}
            </h2>
          </div>

          <div className="card ch-form-panel ds-form-card">
            <form onSubmit={submitDatasetForm} style={{ display: "flex", flexDirection: "column", gap: "var(--space-xl)" }}>

              {/* Секция 1: Основное */}
              <div className="ch-section">
                <div className="ch-section-label">1 — Основное</div>
                <FormField label="Источник данных">
                  <select
                    className="select"
                    name="source_id"
                    value={datasetForm.sourceId}
                    disabled={datasetForm.mode === "edit"}
                    onChange={(e) => setDatasetForm((p) => ({ ...p, sourceId: e.target.value }))}
                  >
                    <option value="">Выберите источник…</option>
                    {(sources || []).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Тип датасета">
                  <select
                    className="select"
                    name="dataset_type"
                    value={datasetForm.datasetType}
                    disabled={datasetTypeLocked}
                    onChange={(e) =>
                      setDatasetForm((p) => ({
                        ...p,
                        datasetType: e.target.value,
                        sql: "",
                        apiMethod: "GET",
                        apiPath: "",
                        apiParams: [{ ...emptyKeyValue }],
                        apiHeaders: [{ ...emptyKeyValue }],
                        apiBody: [{ ...emptyKeyValue }],
                        apiBodyMode: "json",
                        apiRawJsonBody: "",
                        excelSheet: "",
                      }))
                    }
                  >
                    <option value="sql">🗄️ SQL</option>
                    <option value="api">🌐 API</option>
                    <option value="excel">📊 Excel</option>
                  </select>
                </FormField>
                <FormField label="Название">
                  <input
                    className="input"
                    name="name"
                    placeholder="Заказы за период"
                    value={datasetForm.name}
                    onChange={(e) => setDatasetForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </FormField>
                <FormField label="Максимум строк" hint="Ограничение при загрузке данных. Пусто — без ограничения">
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="100000"
                    placeholder="Например, 10000"
                    value={datasetForm.rowLimit}
                    onChange={(e) => setDatasetForm((p) => ({ ...p, rowLimit: e.target.value }))}
                    style={{ maxWidth: 180 }}
                  />
                </FormField>
              </div>

              {/* Секция 2: Данные запроса */}
              <div className="ch-section">
                <div className="ch-section-divider" />
                <div className="ch-section-label">2 — Запрос</div>

                {/* Подстановки hint */}
                <details className="ds-hints-details">
                  <summary className="ds-hints-summary">
                    Подстановки дат: <code>{`{{today}}`}</code>, <code>{`{{start_of_month}}`}</code>…
                  </summary>
                  <div className="ds-hints-body">
                    <p>В SQL, параметрах API и названии листа Excel можно использовать подстановки:</p>
                    <div className="ds-hints-grid">
                      <code>{`{{now}}`}</code><span>текущие дата и время (ISO)</span>
                      <code>{`{{today}}`}</code><span>сегодня</span>
                      <code>{`{{yesterday}}`}</code><span>вчера</span>
                      <code>{`{{start_of_week}}`}</code><span>начало недели</span>
                      <code>{`{{start_of_month}}`}</code><span>начало месяца</span>
                      <code>{`{{start_of_year}}`}</code><span>начало года</span>
                    </div>
                    <p style={{ marginTop: "var(--space-sm)", marginBottom: 0 }}>
                      Формат: <code>{`{{имя}}`}</code> или <code>{`{{today:%Y-%m-%d}}`}</code>.
                      В SQL разрешены только SELECT и WITH (CTE).
                    </p>
                  </div>
                </details>

                {/* SQL */}
                {datasetForm.datasetType === "sql" && (
                  <>
                    {selectedSource?.source_type === "postgres" && sourceTables.length > 0 && (
                      <div className="ch-field">
                        <span className="ch-field-label">Таблицы источника</span>
                        <span className="ch-field-hint">Нажмите — вставка в SQL-запрос</span>
                        <div className="ds-chips-wrap">
                          {sourceTables.map((t) => (
                            <button
                              key={`${t.schema}.${t.name}`}
                              type="button"
                              className="ds-chip"
                              onClick={() => useTableInSql(t)}
                            >
                              {t.schema}.{t.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <FormField label="SQL-запрос" hint="Только SELECT и WITH (CTE). Подстановки дат разрешены.">
                      <textarea
                        className="input ds-textarea"
                        name="sql"
                        rows={5}
                        placeholder="select * from orders where date >= '{{start_of_month}}'"
                        value={datasetForm.sql}
                        onChange={(e) => setDatasetForm((p) => ({ ...p, sql: e.target.value }))}
                      />
                    </FormField>
                  </>
                )}

                {/* API */}
                {datasetForm.datasetType === "api" && (
                  <>
                    <span className="ch-field-hint" style={{ color: "var(--color-text-muted)" }}>
                      Базовый URL задаётся в настройках API-источника.
                    </span>
                    <FormField label="Метод">
                      <select
                        className="select"
                        name="api_method"
                        value={datasetForm.apiMethod === "POST" ? "POST" : "GET"}
                        onChange={(e) =>
                          setDatasetForm((p) => ({
                            ...p,
                            apiMethod: e.target.value,
                            ...(e.target.value === "GET"
                              ? { apiBodyMode: "json", apiRawJsonBody: "", apiBody: [{ ...emptyKeyValue }] }
                              : {}),
                          }))
                        }
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                      </select>
                    </FormField>
                    <FormField label="Путь">
                      <input
                        className="input"
                        name="api_path"
                        placeholder="/orders"
                        value={datasetForm.apiPath}
                        onChange={(e) => setDatasetForm((p) => ({ ...p, apiPath: e.target.value }))}
                      />
                    </FormField>
                    <KeyValueEditor
                      label="Параметры запроса (query)"
                      items={datasetForm.apiParams}
                      onChange={(items) => setDatasetForm((p) => ({ ...p, apiParams: items }))}
                    />
                    <KeyValueEditor
                      label="Заголовки"
                      items={datasetForm.apiHeaders}
                      onChange={(items) => setDatasetForm((p) => ({ ...p, apiHeaders: items }))}
                    />
                    {apiBodyAllowed && (
                      <>
                        <FormField label="Режим тела запроса">
                          <select
                            className="select"
                            name="api_body_mode"
                            value={datasetForm.apiBodyMode}
                            onChange={(e) =>
                              setDatasetForm((p) => ({
                                ...p,
                                apiBodyMode: e.target.value,
                                apiRawJsonBody: "",
                              }))
                            }
                          >
                            <option value="json">JSON</option>
                            <option value="data">Form data</option>
                          </select>
                        </FormField>
                        {datasetForm.apiBodyMode === "json" && (
                          <FormField label="Сырой JSON (необязательно)">
                            <textarea
                              className="input ds-textarea"
                              name="api_raw_json_body"
                              rows={3}
                              placeholder='{"status":"paid","limit":100}'
                              value={datasetForm.apiRawJsonBody}
                              onChange={(e) =>
                                setDatasetForm((p) => ({ ...p, apiRawJsonBody: e.target.value }))
                              }
                            />
                          </FormField>
                        )}
                        <KeyValueEditor
                          label={
                            datasetForm.apiBodyMode === "json"
                              ? "Поля тела (игнорируются, если задан сырой JSON)"
                              : "Поля тела"
                          }
                          items={datasetForm.apiBody}
                          onChange={(items) => setDatasetForm((p) => ({ ...p, apiBody: items }))}
                        />
                      </>
                    )}
                  </>
                )}

                {/* Excel */}
                {datasetForm.datasetType === "excel" && (
                  <FormField label="Лист">
                    {excelSheets.length > 0 ? (
                      <select
                        className="select"
                        name="sheet_name"
                        value={datasetForm.excelSheet}
                        onChange={(e) => setDatasetForm((p) => ({ ...p, excelSheet: e.target.value }))}
                      >
                        <option value="">Выберите лист…</option>
                        {excelSheets.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    ) : (
                      <>
                        {selectedSource?.source_type === "excel" && datasetForm.sourceId && (
                          <span className="ch-field-hint">Загрузка листов…</span>
                        )}
                        <input
                          className="input"
                          name="sheet_name"
                          placeholder="Sheet1"
                          value={datasetForm.excelSheet}
                          onChange={(e) => setDatasetForm((p) => ({ ...p, excelSheet: e.target.value }))}
                        />
                      </>
                    )}
                  </FormField>
                )}
              </div>

              {/* Секция 3: Типы столбцов */}
              {datasetPreviewData?.rows?.length > 0 && (() => {
                const previewCols = Object.keys(datasetPreviewData.rows[0]);
                const TYPE_OPTIONS = [
                  { value: "", label: "Авто" },
                  { value: "str", label: "Текст (str)" },
                  { value: "int", label: "Целое число (int)" },
                  { value: "float", label: "Дробное число (float)" },
                  { value: "bool", label: "Булево (bool)" },
                  { value: "date", label: "Дата (YYYY-MM-DD)" },
                  { value: "time", label: "Время (HH:MM:SS)" },
                  { value: "datetime", label: "Дата+Время" },
                ];
                return (
                  <div className="ch-section">
                    <div className="ch-section-divider" />
                    <div className="ch-section-label">3 — Типы столбцов</div>
                    <span className="ch-field-hint">Приведение типов после загрузки. Обновите предпросмотр чтобы увидеть текущие столбцы.</span>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 8, marginTop: 8 }}>
                      {previewCols.map(col => (
                        <div key={col} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <span style={{ flex: 1, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }} title={col}>{col}</span>
                          <select className="select" style={{ flex: 1, fontSize: 12 }}
                            value={(datasetForm.columnTypes || {})[col] || ""}
                            onChange={e => setDatasetForm(p => ({
                              ...p,
                              columnTypes: { ...(p.columnTypes || {}), [col]: e.target.value || undefined },
                            }))}>
                            {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Секция: Теги */}
              <div className="ch-section">
                <div className="ch-section-divider" />
                <div className="ch-section-label">Теги</div>
                <div className="ch-field">
                  <label className="ch-field-label">Теги</label>
                  <TagSelector
                    selectedTags={datasetForm.tags || []}
                    onChange={(tags) => setDatasetForm((p) => ({ ...p, tags }))}
                    token={token}
                  />
                </div>
              </div>

              {/* Действия */}
              <div className="ch-form-actions">
                <button type="button" className="btn-ghost" onClick={previewDatasetAdHoc}>
                  Предпросмотр
                </button>
                <button type="button" className="btn-ghost" onClick={handleBack}>
                  {datasetForm.mode === "edit" ? "Отмена" : "← Список"}
                </button>
                <button type="submit" className="btn-primary">
                  {datasetForm.mode === "edit" ? "Сохранить" : "Создать датасет"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        /* ── Список ── */
        <div className="ch-list-page">
          <div className="ch-list-header">
            <h1 className="ch-list-title">Датасеты</h1>
            <button type="button" className="btn-primary" onClick={handleCreate}>
              + Создать датасет
            </button>
          </div>

          <div className="ch-filter-bar">
            {DS_FILTER_TYPES.map((ft) => (
              <span
                key={ft.value}
                className={`badge ch-filter-badge${datasetsSourceFilter === ft.value ? " ch-filter-badge--active" : ""}`}
                onClick={() => setDatasetsSourceFilter(ft.value)}
              >
                {ft.label}
              </span>
            ))}
          </div>

          <input
            className="input ch-search-input"
            type="search"
            placeholder="Поиск по названию…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {(() => {
            const allTags = [];
            const seen = new Set();
            for (const d of filteredDatasets) {
              for (const t of (d.tags || [])) {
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
                    style={{ opacity: tagFilter && tagFilter.id !== t.id ? 0.4 : 1 }}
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

          {datasetsLoading ? (
            <SkeletonGrid count={4} height="130px" />
          ) : datasetsError ? (
            <div className="ch-empty">
              <div className="ch-empty-icon">⚠️</div>
              <div className="ch-empty-title">Ошибка загрузки</div>
              <div className="ch-empty-sub">{datasetsError}</div>
              <button type="button" className="btn-primary" onClick={retryDatasets}>Повторить</button>
            </div>
          ) : visibleDatasets.length > 0 ? (
            <>
            <div className="ch-grid">
              {pagedDatasets.map((ds) => {
                const src = (sources || []).find((s) => String(s.id) === String(ds.source_id));
                return (
                  <div key={ds.id} className="card ds-card">
                    <div className="ds-card-top">
                      <div className="ds-card-name">{ds.name}</div>
                      <span className={`badge ${DS_TYPE_BADGE[ds.dataset_type] || "badge--default"}`}>
                        {DS_TYPE_LABEL[ds.dataset_type] || ds.dataset_type}
                      </span>
                    </div>
                    {src && (
                      <div className="ds-card-meta">
                        {src.name}
                      </div>
                    )}
                    {(ds.tags || []).length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                        {ds.tags.map((t) => (
                          <TagBadge key={t.id} tag={t} size="sm" onClick={() => setTagFilter(tagFilter?.id === t.id ? null : t)} />
                        ))}
                      </div>
                    )}
                    {ds.updated_by && (
                      <div className="ds-card-meta">
                        Изменил: {ds.updated_by.full_name || ds.updated_by.email}
                      </div>
                    )}
                    {ds.cache_refreshed_at && (() => {
                      const expired = ds.cache_expires_at && new Date(ds.cache_expires_at) < new Date();
                      return (
                        <div className="ds-cache-row">
                          <span className={`badge ${expired ? "badge--danger" : "badge--success"} ds-cache-badge`}>
                            {expired ? "Кэш устарел" : "Кэш актуален"}
                          </span>
                          <span className="ds-card-meta">
                            {new Date(ds.cache_refreshed_at).toLocaleString("ru-RU", {
                              day: "2-digit", month: "2-digit", year: "numeric",
                              hour: "2-digit", minute: "2-digit",
                            })}
                          </span>
                        </div>
                      );
                    })()}
                    <div className="ds-card-actions">
                      <button
                        type="button"
                        className="btn-ghost ch-icon-btn"
                        title="Скачать CSV"
                        onClick={() => exportDatasetCsv(ds)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                          <polyline points="7 10 12 15 17 10"/>
                          <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost ch-icon-btn"
                        title="Обновить кэш"
                        onClick={() => refreshDataset(ds.id)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="23 4 23 10 17 10"/>
                          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost ch-icon-btn"
                        title="Предпросмотр"
                        onClick={() => previewDataset(ds.id)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                          <circle cx="12" cy="12" r="3"/>
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost ch-icon-btn"
                        title="Редактировать"
                        onClick={() => { startEditDataset(ds); setDatasetsTab("create"); }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                        title="Удалить"
                        onClick={() => deleteDataset(ds.id)}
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
                );
              })}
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
              <div className="ch-empty-icon">🗄️</div>
              <div className="ch-empty-title">
                {search ? "Ничего не найдено" : datasetsSourceFilter ? "Нет датасетов этого типа" : "Нет датасетов"}
              </div>
              <div className="ch-empty-sub">
                {search
                  ? `Нет датасетов с именем «${search}»`
                  : datasetsSourceFilter
                    ? "Выберите другой фильтр или создайте датасет"
                    : "Создайте первый датасет для работы с данными"}
              </div>
              {!datasetsSourceFilter && !search && (
                <button type="button" className="btn-primary" onClick={handleCreate}>
                  + Создать датасет
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Модал превью данных */}
      {datasetPreviewPopupOpen && createPortal(
        <div
          className="db-modal-overlay"
          onClick={closeDatasetPreview}
          role="dialog"
          aria-modal="true"
        >
          <div className="card ch-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="db-modal-header">
              <h2 className="db-modal-title">Предпросмотр данных</h2>
              <button
                type="button"
                className="db-modal-close"
                onClick={closeDatasetPreview}
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>
            <div className="ch-preview-modal-body">
              <DataTable data={datasetPreviewData} />
              {datasetPreviewMode === "ad-hoc" && datasetPreviewData?.has_more && (
                <div style={{ padding: "var(--space-md)", textAlign: "center" }}>
                  <button type="button" className="btn-ghost" onClick={loadMorePreviewAdHoc}>
                    Загрузить ещё {PREVIEW_BATCH_SIZE} строк
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
