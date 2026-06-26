/**
 * Страница «Чарты»: создание и редактирование standalone-диаграмм.
 */
import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChartRenderer, DataTable, SkeletonGrid, Pagination } from "../components/index.js";
import TagBadge from "../components/TagBadge.jsx";
import TagSelector from "../components/TagSelector.jsx";
import { applyComputedFields } from "../chartPipeline.js";

const PAGE_SIZE = 20;

const CHART_TYPE_LABELS = {
  line: "Линейный",
  bar: "Столбчатый",
  horizontal_bar: "Горизонтальный",
  bar_normalized: "Нормированный",
  horizontal_bar_normalized: "Горизонт. норм.",
  area: "С заливкой",
  scatter: "Точечный",
  composed: "Комбинированный",
  pie: "Круговая",
  funnel: "Воронка",
  wordcloud: "Облако слов",
  table: "Таблица",
  pivot_table: "Сводная таблица",
  metric: "Метрика",
};

const CHART_TYPE_ICONS = {
  line: "📈",
  bar: "📊",
  horizontal_bar: "📊",
  bar_normalized: "📊",
  horizontal_bar_normalized: "📊",
  area: "🏔️",
  scatter: "✦",
  composed: "📉",
  pie: "🥧",
  funnel: "🔽",
  wordcloud: "☁️",
  table: "📋",
  pivot_table: "🔄",
  metric: "🔢",
};

const FILTER_TYPES = [
  { value: "all", label: "Все" },
  { value: "line", label: "📈 Линейный" },
  { value: "bar", label: "📊 Столбчатый" },
  { value: "area", label: "🏔️ С заливкой" },
  { value: "composed", label: "📉 Комбо" },
  { value: "scatter", label: "✦ Точечный" },
  { value: "pie", label: "🥧 Круговая" },
  { value: "funnel", label: "🔽 Воронка" },
  { value: "wordcloud", label: "☁️ Облако" },
  { value: "table", label: "📋 Таблица" },
  { value: "metric", label: "🔢 Метрика" },
];

const AGG_OPTIONS = [
  { value: "raw", label: "сырое" },
  { value: "count", label: "count" },
  { value: "countd", label: "countd" },
  { value: "sum", label: "sum" },
  { value: "avg", label: "avg" },
  { value: "min", label: "min" },
  { value: "max", label: "max" },
];

function parseExpr(str) {
  if (!str) return { agg: "count", field: "" };
  const m = str.trim().match(/^(\w+)\((.+)\)$/);
  if (m) return { agg: m[1], field: m[2].trim() };
  return { agg: "raw", field: str.trim() };
}

function buildExpr(agg, field) {
  if (!field) return "";
  return agg === "raw" ? field : `${agg}(${field})`;
}

function buildPreviewMapping(chartForm, chartMapping) {
  const m = {};
  const ct = chartForm.chartType;
  if (["line", "bar", "area", "composed", "scatter", "bar_normalized", "horizontal_bar_normalized"].includes(ct)) {
    if (chartMapping.x) m.x = chartMapping.x;
    if (chartMapping.y?.trim()) m.y = chartMapping.y.trim();
    if (chartMapping.series) m.series = chartMapping.series;
    if (chartMapping.x_trunc && ct !== "scatter") m.x_trunc = chartMapping.x_trunc;
  } else if (["pie", "funnel", "wordcloud"].includes(ct)) {
    if (chartMapping.label) m.label = chartMapping.label;
    if (chartMapping.value) m.value = chartMapping.value;
  } else if (ct === "table") {
    const cols = (chartMapping.columns || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (cols.length) m.columns = cols;
    if (chartMapping.group_by) m.group_by = chartMapping.group_by;
    const agg = (chartMapping.agg_columns || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (agg.length) m.agg_columns = agg;
  } else if (ct === "metric") {
    if (chartMapping.value) m.value = chartMapping.value;
  } else if (ct === "pivot_table") {
    if (chartMapping.pivot_rows) m.pivot_rows = chartMapping.pivot_rows;
    if (chartMapping.pivot_cols) m.pivot_cols = chartMapping.pivot_cols;
    if (chartMapping.pivot_value?.trim()) m.pivot_value = chartMapping.pivot_value.trim();
  }
  const colLabels = chartMapping.column_labels || {};
  if (Object.keys(colLabels).length > 0) m.column_labels = colLabels;
  return m;
}

/* ─── Main component ─────────────────────────────────────────── */

export function ChartsPage({ ctx }) {
  const [typeFilter, setTypeFilter] = useState("all");

  const {
    chartsTab,
    chartPreviewModalOpen,
    closeChartPreviewModal,
    selectedChartForPreview,
    selectedChartData,
    chartDatasetPreviewOpen,
    closeChartDatasetPreview,
    chartDatasetPreviewDatasetId,
    chartDatasetPreviewCache,
    submitChartDefinition,
    resetChartForm,
  } = ctx;

  return (
    <>
      {chartsTab === "create" ? (
        <ChartFormView ctx={ctx} onSubmit={submitChartDefinition} onReset={resetChartForm} />
      ) : (
        <ChartListView ctx={ctx} typeFilter={typeFilter} setTypeFilter={setTypeFilter} />
      )}

      {/* Модал превью чарта */}
      {chartPreviewModalOpen && createPortal(
        <div
          className="db-modal-overlay"
          onClick={closeChartPreviewModal}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="card ch-preview-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="db-modal-header">
              <h2 className="db-modal-title">
                {selectedChartForPreview?.name || "Превью чарта"}
              </h2>
              <button
                type="button"
                className="db-modal-close"
                onClick={closeChartPreviewModal}
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>
            <div className="ch-preview-modal-body">
              {selectedChartForPreview ? (
                <ChartRenderer
                  chart={selectedChartForPreview}
                  data={selectedChartData}
                />
              ) : (
                <DataTable data={selectedChartData} />
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Модал превью датасета */}
      {chartDatasetPreviewOpen && createPortal(
        <div
          className="db-modal-overlay"
          onClick={closeChartDatasetPreview}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="card ch-preview-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="db-modal-header">
              <h2 className="db-modal-title">Данные датасета</h2>
              <button
                type="button"
                className="db-modal-close"
                onClick={closeChartDatasetPreview}
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>
            <div className="ch-preview-modal-body">
              <DataTable
                data={
                  chartDatasetPreviewDatasetId
                    ? chartDatasetPreviewCache[chartDatasetPreviewDatasetId]
                    : null
                }
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

/* ─── List view ──────────────────────────────────────────────── */

function ChartListView({ ctx, typeFilter, setTypeFilter }) {
  const { charts, setChartsTab, resetChartForm, chartsLoading, chartsError, loadCharts: retryCharts } = ctx;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tagFilter, setTagFilter] = useState(null);

  const filteredByType =
    typeFilter === "all"
      ? charts
      : charts.filter((c) => {
          if (typeFilter === "bar")
            return ["bar", "horizontal_bar", "bar_normalized", "horizontal_bar_normalized"].includes(c.chart_type);
          if (typeFilter === "table")
            return c.chart_type === "table" || c.chart_type === "pivot_table";
          return c.chart_type === typeFilter;
        });

  const filteredByTag = tagFilter
    ? filteredByType.filter((c) => (c.tags || []).some((t) => t.id === tagFilter.id))
    : filteredByType;

  const visibleCharts = search.trim()
    ? filteredByTag.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
    : filteredByTag;

  const totalPages = Math.max(1, Math.ceil(visibleCharts.length / PAGE_SIZE));
  const pagedCharts = visibleCharts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [typeFilter, search, tagFilter]);

  const handleCreate = () => {
    resetChartForm();
    setChartsTab("create");
  };

  return (
    <div className="ch-list-page">
      <div className="ch-list-header">
        <h1 className="ch-list-title">Чарты</h1>
        <button type="button" className="btn-primary" onClick={handleCreate}>
          + Создать чарт
        </button>
      </div>

      <div className="ch-filter-bar">
        {FILTER_TYPES.map((ft) => (
          <span
            key={ft.value}
            className={`badge ch-filter-badge${typeFilter === ft.value ? " ch-filter-badge--active" : ""}`}
            onClick={() => setTypeFilter(ft.value)}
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
        for (const c of charts) {
          for (const t of (c.tags || [])) {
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

      {chartsLoading ? (
        <SkeletonGrid count={4} height="110px" />
      ) : chartsError ? (
        <div className="ch-empty">
          <div className="ch-empty-icon">⚠️</div>
          <div className="ch-empty-title">Ошибка загрузки</div>
          <div className="ch-empty-sub">{chartsError}</div>
          <button type="button" className="btn-primary" onClick={retryCharts}>Повторить</button>
        </div>
      ) : visibleCharts.length > 0 ? (
        <>
          <div className="ch-grid">
            {pagedCharts.map((chart) => (
              <ChartCard key={chart.id} chart={chart} ctx={ctx} />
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
          <div className="ch-empty-icon">📊</div>
          <div className="ch-empty-title">
            {typeFilter === "all" ? "Нет чартов" : "Нет чартов этого типа"}
          </div>
          <div className="ch-empty-sub">
            {typeFilter === "all"
              ? "Создайте первый чарт, чтобы начать работу"
              : "Выберите другой фильтр или создайте новый чарт"}
          </div>
          {typeFilter === "all" && (
            <button type="button" className="btn-primary" onClick={handleCreate}>
              + Создать чарт
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Card ───────────────────────────────────────────────────── */

function ChartCard({ chart, ctx }) {
  const { deleteChartDefinition, setSelectedChartForPreview, datasets } = ctx;
  const ds = (datasets || []).find((d) => String(d.id) === String(chart.dataset_id));

  return (
    <div className="card ch-card">
      <div className="ch-card-top">
        <div className="ch-card-name">{chart.name}</div>
        <span className="badge badge--default ch-card-type-badge">
          {CHART_TYPE_ICONS[chart.chart_type]}{" "}
          {CHART_TYPE_LABELS[chart.chart_type] || chart.chart_type}
        </span>
      </div>

      {ds && <div className="ch-card-dataset">Датасет: {ds.name}</div>}

      {(chart.tags || []).length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
          {chart.tags.map((t) => (
            <TagBadge key={t.id} tag={t} size="sm" />
          ))}
        </div>
      )}

      <div className="ch-card-actions">
        <button
          type="button"
          className="btn-ghost ch-icon-btn"
          data-tooltip="Предпросмотр"
          onClick={() => {
            setSelectedChartForPreview(chart);
            ctx.loadChartPreviewData?.(chart.id);
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        <button
          type="button"
          className="btn-ghost ch-icon-btn"
          data-tooltip="Редактировать"
          onClick={() => ctx.startEditChartDefinition?.(chart)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
          </svg>
        </button>
        <button
          type="button"
          className="btn-ghost ch-icon-btn"
          data-tooltip="Копировать"
          onClick={() => ctx.duplicateChart?.(chart.id)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
        </button>
        <button
          type="button"
          className="btn-ghost ch-icon-btn ch-icon-btn--danger"
          data-tooltip="Удалить"
          onClick={() => deleteChartDefinition(chart.id)}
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
}

/* ─── Form view ──────────────────────────────────────────────── */

function ChartFormView({ ctx, onSubmit, onReset }) {
  const { chartForm, setChartsTab, chartFormPreviewData, chartMapping, chartConfig } = ctx;
  const isEdit = chartForm.mode === "edit";

  const handleBack = () => {
    onReset();
    setChartsTab("list");
  };

  const previewChartType =
    chartForm.chartType === "bar" && chartForm.barOrientation === "horizontal"
      ? "horizontal_bar"
      : chartForm.chartType;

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
          {isEdit ? "Редактировать чарт" : "Новый чарт"}
        </h2>
      </div>

      <div className="ch-form-layout">
        <div className="card ch-form-panel">
          <ChartDefinitionForm ctx={ctx} onSubmit={onSubmit} onReset={handleBack} />
        </div>

        <div className="card ch-preview-panel">
          <div className="ch-section-label">Предпросмотр</div>
          {chartFormPreviewData?.rows?.length > 0 ? (
            <div className="ch-preview-content">
              <ChartRenderer
                chart={{
                  name: chartForm.name || "Диаграмма",
                  chart_type: previewChartType,
                  mapping: buildPreviewMapping(chartForm, chartMapping),
                  config: chartConfig,
                }}
                data={chartFormPreviewData}
              />
            </div>
          ) : (
            <div className="ch-preview-empty">
              {chartForm.datasetId
                ? "Выберите поля — предпросмотр обновится автоматически"
                : "Выберите датасет для предпросмотра"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Form ───────────────────────────────────────────────────── */

function ChartDefinitionForm({ ctx, onSubmit, onReset }) {
  const {
    chartForm,
    setChartForm,
    chartMapping,
    setChartMapping,
    chartConfig,
    setChartConfig,
    datasets,
    datasetColumns,
    chartDatasetColumnsLoading,
    loadChartColumns,
    openChartDatasetPreview,
    tableColumnsDropdownOpen,
    setTableColumnsDropdownOpen,
    tableColumnsSearch,
    setTableColumnsSearch,
    tableColumnsDropdownRef,
    pieLabelDropdownOpen,
    setPieLabelDropdownOpen,
    pieLabelSearch,
    setPieLabelSearch,
    pieLabelDropdownRef,
    emptyChartMapping,
    chartFormPreviewData,
  } = ctx;

  const cols = datasetColumns ?? [];
  const computedNames = (chartConfig.computed_fields || []).map(f => f.name).filter(Boolean);
  const allCols = [...cols, ...computedNames];
  const hasDataset = !!chartForm.datasetId;
  const ct = chartForm.chartType;
  const isAxisType = ["line", "bar", "area", "bar_normalized", "horizontal_bar_normalized"].includes(ct);
  const isComposed = ct === "composed";
  const isScatter = ct === "scatter";
  const isPieLike = ["pie", "funnel", "wordcloud"].includes(ct);
  const isTable = ct === "table";
  const isMetric = ct === "metric";
  const isPivotTable = ct === "pivot_table";

  return (
    <form
      onSubmit={onSubmit}
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-xl)" }}
    >
      {/* ── Секция 1: Основное ── */}
      <div className="ch-section">
        <div className="ch-section-label">1 — Основное</div>

        <div className="ch-field">
          <label className="ch-field-label">Название</label>
          <input
            className="input"
            name="name"
            placeholder="Доход по дням"
            value={chartForm.name}
            onChange={(e) => setChartForm((p) => ({ ...p, name: e.target.value }))}
          />
        </div>

        <div className="ch-field">
          <label className="ch-field-label">Тип диаграммы</label>
          <select
            className="select"
            name="chart_type"
            value={chartForm.chartType}
            onChange={(e) => {
              const next = e.target.value;
              setChartForm((p) => ({
                ...p,
                chartType: next,
                barOrientation: next === "bar" ? (p.barOrientation || "vertical") : "vertical",
              }));
              setChartMapping({ ...emptyChartMapping });
            }}
          >
            <option value="line">📈 Линейный</option>
            <option value="bar">📊 Столбчатый</option>
            <option value="bar_normalized">📊 Столбчатый нормированный (100%)</option>
            <option value="horizontal_bar_normalized">📊 Горизонтальный нормированный (100%)</option>
            <option value="area">🏔️ С заливкой (Area)</option>
            <option value="composed">📉 Комбинированный (бар + линия)</option>
            <option value="scatter">✦ Точечный (Scatter)</option>
            <option value="pie">🥧 Круговая</option>
            <option value="funnel">🔽 Воронка</option>
            <option value="wordcloud">☁️ Облако слов</option>
            <option value="table">📋 Таблица</option>
            <option value="pivot_table">🔄 Сводная таблица</option>
            <option value="metric">🔢 Метрика</option>
          </select>
        </div>

        {ct === "bar" && (
          <div className="ch-field">
            <label className="ch-field-label">Ориентация столбцов</label>
            <select
              className="select"
              value={chartForm.barOrientation ?? "vertical"}
              onChange={(e) => setChartForm((p) => ({ ...p, barOrientation: e.target.value }))}
            >
              <option value="vertical">Вертикальная</option>
              <option value="horizontal">Горизонтальная</option>
            </select>
          </div>
        )}

        <div className="ch-field">
          <label className="ch-field-label">Датасет</label>
          <div className="ch-field-row">
            <select
              className="select"
              name="dataset_id"
              value={chartForm.datasetId ?? ""}
              onChange={(e) => {
                const id = e.target.value;
                setChartForm((p) => ({ ...p, datasetId: id }));
                if (id && loadChartColumns) loadChartColumns(id);
              }}
            >
              <option value="">Выберите датасет</option>
              {(datasets ?? []).map((ds) => (
                <option key={ds.id} value={String(ds.id)}>
                  {ds.name}
                </option>
              ))}
            </select>
            {chartForm.datasetId && openChartDatasetPreview && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => openChartDatasetPreview(chartForm.datasetId)}
              >
                Данные
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Секция 2: Настройка осей (после выбора датасета) ── */}
      {hasDataset && (
        <div className="ch-section">
          <div className="ch-section-divider" />
          <div className="ch-section-label">2 — Настройка полей</div>

          {/* line / bar / area */}
          {isAxisType && (
            <>
              <ColField
                label="Ось X"
                hint="Категория — дата, название, регион…"
                value={chartMapping.x ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, x: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <div className="ch-field">
                <label className="ch-field-label">Группировка дат по оси X</label>
                <span className="ch-field-hint">Необязательно — если X содержит даты</span>
                <select
                  className="select"
                  value={chartMapping.x_trunc ?? ""}
                  onChange={(e) => setChartMapping((p) => ({ ...p, x_trunc: e.target.value }))}
                >
                  <option value="">— без группировки —</option>
                  <option value="day">По дню</option>
                  <option value="week">По неделе</option>
                  <option value="month">По месяцу</option>
                  <option value="quarter">По кварталу</option>
                  <option value="year">По году</option>
                </select>
              </div>
              <div className="ch-field">
                <label className="ch-field-label">Ось Y</label>
                <span className="ch-field-hint">Агрегация + поле → строит выражение автоматически</span>
                <FieldAggSelect
                  value={chartMapping.y ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, y: v }))}
                  columns={allCols}
                  loading={chartDatasetColumnsLoading}
                />
              </div>
              <ColField
                label="Серии (необязательно)"
                hint="Разбивает данные на несколько линий / столбцов"
                value={chartMapping.series ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, series: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
                optional
              />
            </>
          )}

          {/* composed */}
          {isComposed && (
            <>
              <ColField
                label="Ось X"
                hint="Категория для подписей"
                value={chartMapping.x ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, x: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <div className="ch-field">
                <label className="ch-field-label">Группировка дат по оси X</label>
                <span className="ch-field-hint">Необязательно — если X содержит даты</span>
                <select
                  className="select"
                  value={chartMapping.x_trunc ?? ""}
                  onChange={(e) => setChartMapping((p) => ({ ...p, x_trunc: e.target.value }))}
                >
                  <option value="">— без группировки —</option>
                  <option value="day">По дню</option>
                  <option value="week">По неделе</option>
                  <option value="month">По месяцу</option>
                  <option value="quarter">По кварталу</option>
                  <option value="year">По году</option>
                </select>
              </div>
              <div className="ch-field">
                <label className="ch-field-label">Ось Y — столбцы</label>
                <span className="ch-field-hint">Выражение для столбцов (bar)</span>
                <FieldAggSelect
                  value={chartMapping.y ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, y: v }))}
                  columns={allCols}
                  loading={chartDatasetColumnsLoading}
                />
              </div>
              <div className="ch-field">
                <label className="ch-field-label">Линия поверх (необязательно)</label>
                <span className="ch-field-hint">Выражение для линии (line)</span>
                <FieldAggSelect
                  value={chartMapping.series ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, series: v }))}
                  columns={allCols}
                  loading={chartDatasetColumnsLoading}
                  optional
                />
              </div>
            </>
          )}

          {/* scatter */}
          {isScatter && (
            <>
              <ColField
                label="Ось X (числовое поле)"
                hint="Числовое поле для горизонтальной оси"
                value={chartMapping.x ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, x: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <ColField
                label="Ось Y (числовое поле)"
                hint="Числовое поле для вертикальной оси"
                value={chartMapping.y ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, y: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <ColField
                label="Серии (необязательно)"
                hint="Разбивает точки по цвету"
                value={chartMapping.series ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, series: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
                optional
              />
            </>
          )}

          {/* pie / funnel / wordcloud */}
          {isPieLike && (
            <>
              <div className="ch-field" ref={pieLabelDropdownRef}>
                <label className="ch-field-label">Поле подписи</label>
                <span className="ch-field-hint">Категория для подписей сегментов</span>
                <MultiColSelect
                  value={chartMapping.label ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, label: v }))}
                  cols={allCols}
                  open={pieLabelDropdownOpen}
                  setOpen={setPieLabelDropdownOpen}
                  search={pieLabelSearch}
                  setSearch={setPieLabelSearch}
                  placeholder="Выберите поля…"
                  itemLabel="полей"
                />
              </div>
              <div className="ch-field">
                <label className="ch-field-label">Значение</label>
                <span className="ch-field-hint">Выражение для величины сегмента</span>
                <FieldAggSelect
                  value={chartMapping.value ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, value: v }))}
                  columns={allCols}
                  loading={chartDatasetColumnsLoading}
                />
              </div>
            </>
          )}

          {/* table */}
          {isTable && (
            <>
              <div className="ch-field">
                <label className="ch-field-label">Группировать по</label>
                <span className="ch-field-hint">Необязательно — уникальные значения поля становятся строками таблицы</span>
                <select
                  className="select"
                  value={chartMapping.group_by ?? ""}
                  onChange={(e) => setChartMapping((p) => ({ ...p, group_by: e.target.value }))}
                >
                  <option value="">— не группировать —</option>
                  {allCols.map((col) => (
                    <option key={col} value={col}>{col}</option>
                  ))}
                </select>
              </div>

              <div className="ch-field" ref={tableColumnsDropdownRef}>
                <label className="ch-field-label">Колонки для отображения</label>
                <span className="ch-field-hint">
                  {chartMapping.group_by
                    ? "Поля датасета, которые войдут в таблицу (без агрегации)"
                    : "Выберите колонки, которые будут показаны в таблице"}
                </span>
                <MultiColSelect
                  value={chartMapping.columns ?? ""}
                  onChange={(v) => setChartMapping((p) => ({ ...p, columns: v }))}
                  cols={allCols}
                  open={tableColumnsDropdownOpen}
                  setOpen={setTableColumnsDropdownOpen}
                  search={tableColumnsSearch}
                  setSearch={setTableColumnsSearch}
                  placeholder="Выбрать колонки…"
                  itemLabel="колонок"
                />
              </div>

              {chartMapping.group_by && (
                <div className="ch-field">
                  <label className="ch-field-label">Агрегированные столбцы</label>
                  <span className="ch-field-hint">
                    Выражения через запятую: <code>avg([Оценка]), count(*), sum([Сумма])</code>
                  </span>
                  <input
                    className="input"
                    type="text"
                    placeholder="avg(Оценка), count(*)"
                    value={chartMapping.agg_columns ?? ""}
                    onChange={(e) => setChartMapping((p) => ({ ...p, agg_columns: e.target.value }))}
                  />
                </div>
              )}
            </>
          )}

          {/* metric */}
          {isMetric && (
            <div className="ch-field">
              <label className="ch-field-label">Значение</label>
              <span className="ch-field-hint">Агрегация + поле → одно число на карточке</span>
              <FieldAggSelect
                value={chartMapping.value ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, value: v }))}
                columns={allCols}
                loading={chartDatasetColumnsLoading}
              />
            </div>
          )}

          {/* pivot_table */}
          {isPivotTable && (
            <>
              <ColField
                label="Строки (Row)"
                hint="Поле, уникальные значения которого станут строками"
                value={chartMapping.pivot_rows ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, pivot_rows: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <ColField
                label="Столбцы (Col)"
                hint="Поле, уникальные значения которого станут заголовками столбцов"
                value={chartMapping.pivot_cols ?? ""}
                onChange={(v) => setChartMapping((p) => ({ ...p, pivot_cols: v }))}
                cols={allCols}
                loading={chartDatasetColumnsLoading}
              />
              <div className="ch-field">
                <label className="ch-field-label">Значение ячейки</label>
                <span className="ch-field-hint">Выражение агрегации: <code>sum([Revenue])</code>, <code>avg([Score])</code>, <code>count(*)</code></span>
                <input
                  className="input"
                  type="text"
                  placeholder="sum([Revenue])"
                  value={chartMapping.pivot_value ?? ""}
                  onChange={(e) => setChartMapping((p) => ({ ...p, pivot_value: e.target.value }))}
                />
              </div>
            </>
          )}

          {/* Переименование полей — для table и pivot_table */}
          {(isTable || isPivotTable) && (() => {
            const colsToRename = isTable
              ? [
                  ...(chartMapping.group_by ? [chartMapping.group_by] : []),
                  ...(chartMapping.columns || "").split(",").map(s => s.trim()).filter(Boolean),
                  ...(chartMapping.agg_columns || "").split(",").map(s => {
                    const m = s.trim().match(/^\s*(count|countd|sum|avg|min|max)\s*\(\s*\[?([^\])\s]+)\]?\s*\)\s*$/i);
                    if (!m) return s.trim();
                    const op = m[1].toLowerCase(), f = m[2];
                    return f === "*" ? op : `${op}_${f}`;
                  }).filter(Boolean),
                ]
              : [
                  ...(chartMapping.pivot_rows ? [chartMapping.pivot_rows] : []),
                ];
            if (colsToRename.length === 0) return null;
            return (
              <div className="ch-field">
                <label className="ch-field-label">Переименование столбцов</label>
                <span className="ch-field-hint">Необязательно — укажите отображаемое название вместо технического</span>
                {colsToRename.map((col) => (
                  <div key={col} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span style={{ minWidth: 140, fontSize: 12, color: "var(--color-text-muted)", fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis" }}>{col}</span>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder={col}
                      value={(chartMapping.column_labels || {})[col] ?? ""}
                      onChange={(e) => setChartMapping((p) => ({
                        ...p,
                        column_labels: { ...(p.column_labels || {}), [col]: e.target.value },
                      }))}
                    />
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* ── Секция 3: Вычисляемые поля ── */}
      {hasDataset && (
        <ComputedFieldsSection
          config={chartConfig}
          setConfig={setChartConfig}
          cols={cols}
          previewData={chartFormPreviewData}
        />
      )}

      {/* ── Секция 3: Сортировка ── */}
      {hasDataset && !isMetric && (
        <SortingSection
          config={chartConfig}
          setConfig={setChartConfig}
          cols={allCols}
        />
      )}

      {hasDataset && (
        <FiltersSection
          config={chartConfig}
          setConfig={setChartConfig}
          cols={allCols}
          previewData={chartFormPreviewData}
        />
      )}

      {hasDataset && !isMetric && (
        <LabelsSection
          config={chartConfig}
          setConfig={setChartConfig}
          chartType={ct}
        />
      )}

      {hasDataset && !isMetric && (
        <ColorsSection
          config={chartConfig}
          setConfig={setChartConfig}
          previewData={chartFormPreviewData}
          chartMapping={chartMapping}
          chartForm={chartForm}
        />
      )}

      {hasDataset && ["bar", "horizontal_bar", "pie", "funnel"].includes(ct) && (
        <HierarchySection
          config={chartConfig}
          setConfig={setChartConfig}
          cols={allCols}
        />
      )}

      {/* ── Теги ── */}
      <div className="ch-section">
        <div className="ch-section-divider" />
        <div className="ch-section-label">Теги</div>
        <div className="ch-field">
          <label className="ch-field-label">Теги</label>
          <TagSelector
            selectedTags={chartForm.tags || []}
            onChange={(tags) => ctx.setChartForm?.((p) => ({ ...p, tags }))}
            token={ctx.token}
          />
        </div>
      </div>

      {/* ── Действия ── */}
      <div className="ch-form-actions">
        <button type="button" className="btn-ghost" onClick={onReset}>
          {chartForm.mode === "edit" ? "Отмена" : "← Список"}
        </button>
        <button type="submit" className="btn-primary">
          {chartForm.mode === "edit" ? "Сохранить" : "Создать чарт"}
        </button>
      </div>
    </form>
  );
}

/* ─── FieldAggSelect ─────────────────────────────────────────── */

function FieldAggSelect({ value, onChange, columns, loading, optional }) {
  const parsed = parseExpr(value);
  const [agg, setAgg] = useState(parsed.agg || "count");
  const [field, setField] = useState(parsed.field || "");

  useEffect(() => {
    const p = parseExpr(value);
    setAgg(p.agg || "count");
    setField(p.field || "");
  }, [value]);

  const handleAgg = (a) => {
    setAgg(a);
    onChange(buildExpr(a, field));
  };
  const handleField = (f) => {
    setField(f);
    onChange(buildExpr(agg, f));
  };

  return (
    <div className="ch-field-agg-row">
      <select className="select ch-agg-select" value={agg} onChange={(e) => handleAgg(e.target.value)}>
        {optional && <option value="">—</option>}
        {AGG_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <select
        className="select"
        value={field}
        onChange={(e) => handleField(e.target.value)}
        disabled={!columns?.length}
      >
        <option value="">{loading ? "Загрузка…" : "Поле…"}</option>
        {(columns || []).map((col) => (
          <option key={col} value={col}>
            {col}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ─── ColField ───────────────────────────────────────────────── */

function ColField({ label, hint, value, onChange, cols, loading, optional }) {
  return (
    <div className="ch-field">
      <label className="ch-field-label">{label}</label>
      {hint && <span className="ch-field-hint">{hint}</span>}
      <select
        className="select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={!cols.length}
      >
        <option value="">
          {loading ? "Загрузка…" : optional ? "— (необязательно)" : "Выберите поле…"}
        </option>
        {cols.map((col) => (
          <option key={col} value={col}>
            {col}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ─── MultiColSelect ─────────────────────────────────────────── */

function MultiColSelect({ value, onChange, cols, open, setOpen, search, setSearch, placeholder, itemLabel }) {
  const selected = (value || "").split(",").map((s) => s.trim()).filter(Boolean);
  const filtered = (cols || []).filter(
    (col) => !search?.trim() || col.toLowerCase().includes(search.toLowerCase())
  );

  const toggle = (col) => {
    const next = selected.includes(col)
      ? selected.filter((c) => c !== col)
      : [...selected, col];
    onChange(next.join(", "));
  };

  return (
    <div className="ch-multiselect">
      <button
        type="button"
        className="select ch-multiselect-trigger"
        onClick={() =>
          setOpen((v) => {
            if (!v) setSearch("");
            return !v;
          })
        }
        aria-expanded={open}
      >
        {selected.length
          ? `Выбрано ${itemLabel || "полей"}: ${selected.length}`
          : placeholder || "Выберите поля…"}
      </button>
      {open && (
        <div className="ch-multiselect-dropdown">
          <input
            type="text"
            className="input ch-multiselect-search"
            placeholder="Поиск…"
            value={search ?? ""}
            onChange={(e) => setSearch(e.target.value)}
            onClick={(e) => e.stopPropagation()}
          />
          <div className="ch-multiselect-list">
            {filtered.map((col) => (
              <label key={col} className="ch-multiselect-item">
                <input
                  type="checkbox"
                  checked={selected.includes(col)}
                  onChange={() => toggle(col)}
                />
                <span>{col}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── FaqTooltip ─────────────────────────────────────────────── */

const iconStyle = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  width: 15, height: 15, borderRadius: "50%",
  background: "var(--color-surface-2)", border: "1px solid var(--color-border)",
  color: "var(--color-text-muted)", fontSize: 9, cursor: "help",
  fontWeight: "bold", flexShrink: 0, userSelect: "none",
};

function FaqTooltip({ text, scrollable }) {
  const [open, setOpen] = useState(false);

  if (!scrollable) {
    return (
      <span className="faq-tooltip" data-tooltip={text} style={iconStyle}>?</span>
    );
  }

  return (
    <span style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <span style={iconStyle}>?</span>
      {open && (
        <div style={{
          position: "absolute", bottom: "calc(100% + 6px)", left: 0, zIndex: 9999,
          width: 320, maxHeight: 280, overflowY: "auto",
          background: "var(--color-text-primary)", color: "var(--color-bg-primary)",
          borderRadius: 6, padding: "10px 12px", fontSize: 12,
          fontFamily: "var(--font-ui, sans-serif)", lineHeight: 1.65,
          whiteSpace: "pre-wrap", wordBreak: "break-word", fontWeight: 400,
          boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
          scrollbarWidth: "thin",
        }}>
          {text}
        </div>
      )}
    </span>
  );
}

/* ─── Sorting Section ────────────────────────────────────────── */

function SortingSection({ config, setConfig, cols }) {
  const sorting = config.sorting || [];

  const addRule = () => {
    setConfig(p => ({
      ...p,
      sorting: [...(p.sorting || []), { field: cols[0] || "", direction: "asc", date_calendar: false }],
    }));
  };

  const removeRule = (i) => {
    setConfig(p => ({ ...p, sorting: p.sorting.filter((_, idx) => idx !== i) }));
  };

  const updateRule = (i, patch) => {
    setConfig(p => ({
      ...p,
      sorting: p.sorting.map((r, idx) => idx === i ? { ...r, ...patch } : r),
    }));
  };

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        4 — Сортировка
        <FaqTooltip text={"Сортировка данных на чарте.\n\nПример: поле «Дата» по возрастанию (A→Z)\nПример: поле «Сумма» по убыванию (9→0)\n«Дата-календарь» — сортирует хронологически, а не алфавитно\nМожно добавить несколько правил сортировки"} />
      </div>

      {sorting.map((rule, i) => (
        <div key={i} className="ch-field" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select
            className="select"
            style={{ flex: 2 }}
            value={rule.field}
            onChange={e => updateRule(i, { field: e.target.value })}
          >
            {cols.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            className="select"
            style={{ flex: 1 }}
            value={rule.direction}
            onChange={e => updateRule(i, { direction: e.target.value })}
          >
            <option value="asc">↑ По возрастанию</option>
            <option value="desc">↓ По убыванию</option>
          </select>
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, whiteSpace: "nowrap" }}>
            <input
              type="checkbox"
              checked={!!rule.date_calendar}
              onChange={e => updateRule(i, { date_calendar: e.target.checked })}
            />
            Дата
          </label>
          <button type="button" className="btn-ghost ch-icon-btn ch-icon-btn--danger" onClick={() => removeRule(i)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      ))}

      <button type="button" className="btn-ghost" style={{ alignSelf: "flex-start" }} onClick={addRule} disabled={!cols.length}>
        + Добавить сортировку
      </button>
    </div>
  );
}

/* ─── Filters Section ────────────────────────────────────────── */

const FILTER_OPS_STRING = [
  { value: "eq", label: "равно" },
  { value: "neq", label: "не равно" },
  { value: "contains", label: "содержит" },
  { value: "not_contains", label: "не содержит" },
  { value: "in", label: "в списке" },
  { value: "is_null", label: "пусто" },
  { value: "is_not_null", label: "не пусто" },
];
const FILTER_OPS_NUMBER = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "between", label: "между" },
  { value: "is_null", label: "пусто" },
];
const FILTER_OPS_DATE = [
  { value: "date_between", label: "между датами" },
  { value: "date_last_n_days", label: "последние N дней" },
  { value: "date_current_month", label: "текущий месяц" },
  { value: "date_current_year", label: "текущий год" },
  { value: "is_null", label: "пусто" },
];

function guessFieldType(field, cols) {
  if (!field) return "string";
  const fl = field.toLowerCase();
  if (/date|time|dt|день|дата|месяц|год|period/.test(fl)) return "date";
  if (/amount|sum|total|qty|count|price|cost|revenue|profit|sales|num|кол|сумм|цена|итого|выручка|прибыль|количество|число/.test(fl)) return "number";
  if (/active|flag|bool|enabled|is_/.test(fl)) return "bool";
  // If column name is a pure number or has _id suffix, treat as number
  if (/^\d+$/.test(field) || /_id$/.test(fl)) return "number";
  return "string";
}

function FilterRow({ filter, idx, cols, previewData, onChange, onRemove }) {
  const fieldName = typeof filter.field === "object" ? filter.field?.name : filter.field;
  const fieldType = guessFieldType(fieldName, cols);
  const ops = fieldType === "number" ? FILTER_OPS_NUMBER : fieldType === "date" ? FILTER_OPS_DATE : FILTER_OPS_STRING;
  const noValue = ["is_null", "is_not_null", "date_current_month", "date_current_year"].includes(filter.op);

  const getColName = (c) => (typeof c === "object" ? c.name : c);

  const fieldUniqueVals = fieldName && previewData?.rows
    ? [...new Set(previewData.rows.map(r => r[fieldName]).filter(v => v != null))].slice(0, 50)
    : [];
  const selectedIn = Array.isArray(filter.value) ? filter.value.map(String) : (filter.value ? [String(filter.value)] : []);
  const toggleIn = (v) => {
    const sv = String(v);
    const next = selectedIn.includes(sv) ? selectedIn.filter(x => x !== sv) : [...selectedIn, sv];
    onChange({ ...filter, value: next });
  };

  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-start", flexWrap: "wrap", marginBottom: 6 }}>
      <select className="select" style={{ flex: 2, minWidth: 120 }} value={filter.field}
        onChange={e => onChange({ ...filter, field: e.target.value, op: "eq", value: "" })}>
        <option value="">Выберите поле</option>
        {cols.map((c, i) => <option key={i} value={getColName(c)}>{getColName(c)}</option>)}
      </select>
      <select className="select" style={{ flex: 1, minWidth: 100 }} value={filter.op}
        onChange={e => onChange({ ...filter, op: e.target.value, value: "" })}>
        {ops.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {!noValue && filter.op !== "between" && filter.op !== "date_between" && filter.op !== "in" && (
        <input className="input" style={{ flex: 2, minWidth: 100 }} placeholder="Значение"
          value={filter.value ?? ""}
          onChange={e => onChange({ ...filter, value: e.target.value })} />
      )}
      {filter.op === "in" && (
        <div style={{ flex: 3, minWidth: 140, maxHeight: 110, overflowY: "auto", border: "1px solid var(--color-border)", borderRadius: 6, padding: "4px 8px", display: "flex", flexWrap: "wrap", gap: 4 }}>
          {fieldUniqueVals.length === 0
            ? <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>Нет данных для выбора</span>
            : fieldUniqueVals.map(v => (
                <label key={String(v)} style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>
                  <input type="checkbox" checked={selectedIn.includes(String(v))} onChange={() => toggleIn(v)} />
                  {String(v)}
                </label>
              ))
          }
        </div>
      )}
      {(filter.op === "between" || filter.op === "date_between") && (
        <>
          <input className="input" style={{ flex: 1, minWidth: 80 }}
            placeholder={filter.op === "date_between" ? "от (YYYY-MM-DD)" : "от"}
            value={Array.isArray(filter.value) ? filter.value[0] : ""}
            onChange={e => onChange({ ...filter, value: [e.target.value, Array.isArray(filter.value) ? filter.value[1] : ""] })} />
          <input className="input" style={{ flex: 1, minWidth: 80 }}
            placeholder={filter.op === "date_between" ? "до (YYYY-MM-DD)" : "до"}
            value={Array.isArray(filter.value) ? filter.value[1] : ""}
            onChange={e => onChange({ ...filter, value: [Array.isArray(filter.value) ? filter.value[0] : "", e.target.value] })} />
        </>
      )}
      <button type="button" className="btn-ghost ch-icon-btn ch-icon-btn--danger" style={{ marginTop: 2 }} onClick={onRemove}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  );
}

/* ─── Labels Section ─────────────────────────────────────────── */

function LabelsSection({ config, setConfig, chartType }) {
  const labels = config.labels || {};
  const update = (patch) => setConfig(p => ({ ...p, labels: { ...p.labels, ...patch } }));
  const isPie = ["pie", "funnel"].includes(chartType);
  const showPercentOpt = isPie;

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        6 — Подписи данных
        <FaqTooltip text={"Подписи значений прямо на чарте.\n\nВключить → выбрать что показывать: значение и/или %\nФормат: «1 000» — с разрядами, «1 000,00» — с копейками, «%» — проценты\nПрефикс/Суффикс: добавить ₽ или \" шт.\" к значению\nПозиция: сверху/снизу/внутри бара или снаружи\nСкрывать перекрывающиеся — убирает подписи, которые накладываются"} />
      </div>

      <div className="ch-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <input type="checkbox" id="labels-enabled" checked={!!labels.enabled}
          onChange={e => update({ enabled: e.target.checked })} />
        <label htmlFor="labels-enabled" style={{ cursor: "pointer" }}>Показывать подписи</label>
      </div>

      {labels.enabled && (
        <>
          <div className="ch-field" style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={!!labels.show_value} onChange={e => update({ show_value: e.target.checked })} />
              Значение
            </label>
            {showPercentOpt && (
              <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={!!labels.show_percent} onChange={e => update({ show_percent: e.target.checked })} />
                Процент
              </label>
            )}
          </div>

          <div className="ch-field">
            <label className="ch-field-label">Формат числа</label>
            <select className="select" value={labels.format || "number"} onChange={e => update({ format: e.target.value })}>
              <option value="number">Без изменений</option>
              <option value="grouped">1 000</option>
              <option value="decimal">1 000,00</option>
              <option value="percent">%</option>
            </select>
          </div>

          <div className="ch-field" style={{ flexDirection: "row", gap: 8 }}>
            <div style={{ flex: 1 }}>
              <label className="ch-field-label">Префикс</label>
              <input className="input" placeholder="₽" value={labels.prefix || ""}
                onChange={e => update({ prefix: e.target.value })} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="ch-field-label">Суффикс</label>
              <input className="input" placeholder=" шт." value={labels.suffix || ""}
                onChange={e => update({ suffix: e.target.value })} />
            </div>
          </div>

          <div className="ch-field">
            <label className="ch-field-label">Позиция</label>
            <select className="select" value={labels.position || "top"} onChange={e => update({ position: e.target.value })}>
              <option value="top">Сверху</option>
              <option value="center">По центру</option>
              <option value="inside">Внутри</option>
              <option value="outside">Снаружи</option>
              <option value="bottom">Снизу</option>
            </select>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13 }}>
            <input type="checkbox" checked={!!labels.hide_overlapping}
              onChange={e => update({ hide_overlapping: e.target.checked })} />
            Скрывать перекрывающиеся
          </label>
        </>
      )}
    </div>
  );
}

function FiltersSection({ config, setConfig, cols, previewData }) {
  const filters = config.chart_filters || [];

  const getColName = (c) => (typeof c === "object" ? c.name : c);

  const addFilter = () => {
    const defaultField = getColName(cols[0]) || "";
    setConfig(p => ({ ...p, chart_filters: [...(p.chart_filters || []), { field: defaultField, op: "eq", value: "" }] }));
  };

  const updateFilter = (i, updated) => {
    setConfig(p => ({ ...p, chart_filters: p.chart_filters.map((f, idx) => idx === i ? updated : f) }));
  };

  const removeFilter = (i) => {
    setConfig(p => ({ ...p, chart_filters: p.chart_filters.filter((_, idx) => idx !== i) }));
  };

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        5 — Фильтры чарта
        <FaqTooltip text={"Фильтруют данные только для этого чарта.\n\nПример: поле «Статус» = «Активный»\nПример: поле «Сумма» > 1000\nПринадлежит: выберите несколько значений из списка"} />
      </div>
      <span className="ch-field-hint">Применяются только к этому чарту, поверх фильтров дашборда</span>

      {filters.map((f, i) => (
        <FilterRow key={i} filter={f} idx={i} cols={cols} previewData={previewData}
          onChange={updated => updateFilter(i, updated)}
          onRemove={() => removeFilter(i)} />
      ))}

      <button type="button" className="btn-ghost" style={{ alignSelf: "flex-start" }} onClick={addFilter} disabled={!cols.length}>
        + Добавить фильтр
      </button>
    </div>
  );
}

/* ─── Colors Section ─────────────────────────────────────────── */

function ColorsSection({ config, setConfig, previewData, chartMapping, chartForm }) {
  const colors = config.colors || {};
  const update = (patch) => setConfig(p => ({ ...p, colors: { ...p.colors, ...patch } }));

  const isPieLike = ["pie", "funnel", "wordcloud"].includes(chartForm?.chartType);
  const dimField = isPieLike
    ? (chartMapping?.label || "").split(",")[0].trim()
    : (chartMapping?.x || "");
  const uniqueSegments = previewData?.rows && dimField
    ? [...new Set(previewData.rows.map(r => r[dimField]).filter(v => v != null))]
    : [];

  const addConditional = (type) => {
    const rule = type === "above_avg"
      ? { type: "above_avg", color: "#4CAF50" }
      : type === "below_avg"
      ? { type: "below_avg", color: "#F44336" }
      : { type: "threshold", operator: "gt", value: 0, color: "#FF9800" };
    update({ conditional: [...(colors.conditional || []), rule] });
  };

  const removeConditional = (i) => {
    update({ conditional: colors.conditional.filter((_, idx) => idx !== i) });
  };

  const updateConditional = (i, patch) => {
    update({ conditional: colors.conditional.map((r, idx) => idx === i ? { ...r, ...patch } : r) });
  };

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        7 — Цвета
        <FaqTooltip text={"Управление цветовой схемой чарта.\n\nПо измерению — разные цвета для каждого значения оси X или сегмента\nВручную — выбрать цвет для каждого конкретного значения\nГрадиент — плавный переход от мин. к макс. значению\nУсловное — красный если ниже среднего, зелёный если выше\n\nПалитры: Стандартная, Пастельная, Яркая, Монохром"} />
      </div>

      <div className="ch-field">
        <label className="ch-field-label">Режим</label>
        <select className="select" value={colors.mode || "default"} onChange={e => update({ mode: e.target.value })}>
          <option value="default">По умолчанию (Recharts)</option>
          <option value="dimension">По измерению</option>
          <option value="gradient">Градиент</option>
          <option value="manual">Вручную</option>
          <option value="conditional">Условное окрашивание</option>
        </select>
      </div>

      {["dimension", "manual"].includes(colors.mode) && (
        <>
          <div className="ch-field">
            <label className="ch-field-label">Палитра</label>
            <select className="select" value={colors.palette || "default"} onChange={e => update({ palette: e.target.value })}>
              <option value="default">Стандартная</option>
              <option value="pastel">Пастельная</option>
              <option value="vibrant">Яркая</option>
              <option value="monochrome">Монохром</option>
            </select>
          </div>
          {colors.mode === "manual" && uniqueSegments.slice(0, 20).map(seg => (
            <div key={seg} className="ch-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1, fontSize: 13 }}>{String(seg)}</span>
              <input type="color" value={colors.manual?.[seg] || "#0054FF"}
                onChange={e => update({ manual: { ...colors.manual, [seg]: e.target.value } })} />
            </div>
          ))}
        </>
      )}

      {colors.mode === "gradient" && (
        <div className="ch-field" style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <div>
            <label className="ch-field-label">Мин. цвет</label>
            <input type="color" value={colors.gradient?.min_color || "#E3F2FD"}
              onChange={e => update({ gradient: { ...colors.gradient, min_color: e.target.value } })} />
          </div>
          <div>
            <label className="ch-field-label">Макс. цвет</label>
            <input type="color" value={colors.gradient?.max_color || "#0054FF"}
              onChange={e => update({ gradient: { ...colors.gradient, max_color: e.target.value } })} />
          </div>
        </div>
      )}

      {colors.mode === "conditional" && (
        <>
          {(colors.conditional || []).map((rule, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
              <span style={{ fontSize: 12, color: "var(--color-text-secondary)", flex: 2 }}>
                {rule.type === "above_avg" ? "Выше среднего" :
                 rule.type === "below_avg" ? "Ниже среднего" :
                 `Порог ${rule.operator} ${rule.value}`}
              </span>
              <input type="color" value={rule.color || "#FF9800"}
                onChange={e => updateConditional(i, { color: e.target.value })} />
              {rule.type === "threshold" && (
                <>
                  <select className="select" style={{ width: 60 }} value={rule.operator}
                    onChange={e => updateConditional(i, { operator: e.target.value })}>
                    <option value="lt">&lt;</option>
                    <option value="lte">≤</option>
                    <option value="gt">&gt;</option>
                    <option value="gte">≥</option>
                  </select>
                  <input className="input" style={{ width: 70 }} type="number" value={rule.value}
                    onChange={e => updateConditional(i, { value: Number(e.target.value) })} />
                </>
              )}
              <button type="button" className="btn-ghost ch-icon-btn ch-icon-btn--danger" onClick={() => removeConditional(i)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn-ghost" style={{ fontSize: 12 }} onClick={() => addConditional("above_avg")}>+ Выше среднего</button>
            <button type="button" className="btn-ghost" style={{ fontSize: 12 }} onClick={() => addConditional("below_avg")}>+ Ниже среднего</button>
            <button type="button" className="btn-ghost" style={{ fontSize: 12 }} onClick={() => addConditional("threshold")}>+ Порог</button>
          </div>
        </>
      )}

      <div className="ch-field">
        <label className="ch-field-label">Цвет для пустых значений</label>
        <input type="color" value={colors.empty_color || "#CCCCCC"}
          onChange={e => update({ empty_color: e.target.value })} />
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13 }}>
        <input type="checkbox" checked={colors.show_legend !== false}
          onChange={e => update({ show_legend: e.target.checked })} />
        Показывать легенду
      </label>
    </div>
  );
}

/* ─── Computed Fields Section ────────────────────────────────── */

function ComputedFieldRow({ field, fieldIndex, allFields, previewData, onChange, onRemove, onApply }) {
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [applied, setApplied] = useState(false);

  // Локальное состояние формулы — не вызывает onChange при каждом нажатии клавиши
  const [localExpr, setLocalExpr] = useState(field.expression);
  const debounceRef = useRef(null);

  // Синхронизация если родитель сбросил поле (например, очистка формы)
  useEffect(() => {
    setLocalExpr(field.expression);
  }, [field.expression]);

  const handleExprChange = (val) => {
    setLocalExpr(val);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onChange({ expression: val });
    }, 600);
  };

  // Ключ зависимости: только предыдущие поля влияют на availableCols текущего поля
  const prevFieldsKey = useMemo(
    () => (allFields || []).slice(0, fieldIndex).map(f => `${f.name}|${f.expression}|${f.mode}`).join("§"),
    [allFields, fieldIndex]
  );

  const availableCols = useMemo(() => {
    if (!previewData?.rows?.length) return [];
    const prevFields = (allFields || []).slice(0, fieldIndex);
    return Object.keys(applyComputedFields(previewData.rows, prevFields)[0] || {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewData?.rows, prevFieldsKey]);

  const testExpression = async () => {
    if (!previewData?.rows?.length || !localExpr) return;
    setPreview(null);
    setPreviewError(null);
    try {
      const { compileExpression } = await import("../chartFunctions.js");
      // Прогоняем все предыдущие поля, чтобы их значения были доступны в текущем
      const prevFields = (allFields || []).slice(0, fieldIndex);
      const baseRows = applyComputedFields(previewData.rows, prevFields);
      const availableCols = Object.keys(baseRows[0] || {});

      const fn = compileExpression(localExpr);
      const referencedCols = (localExpr.match(/\[([^\]]+)\]/g) || []).map(m => m.slice(1, -1));
      const unknownCols = referencedCols.filter(c => !availableCols.includes(c));
      let hint = "";
      if (unknownCols.length > 0) hint = `⚠ Колонки не найдены: ${unknownCols.map(c => `[${c}]`).join(", ")}`;

      const isColumn = (field.mode ?? "column") === "column";
      if (isColumn) {
        const val = fn(baseRows[0], baseRows);
        const result = val === null || val === undefined ? "—" : String(val);
        if (!hint && (result === "0" || result === "0.00") && referencedCols.length > 0)
          hint = "ℹ Результат 0 — убедитесь, что названия колонок совпадают с регистром";
        setPreview({ scalar: result, hint, total: baseRows.length });
      } else {
        const sample = baseRows.slice(0, 5);
        const rows = sample.map(r => {
          const val = fn(r, null);
          const inputVals = referencedCols.filter(c => availableCols.includes(c)).map(c => ({ col: c, val: r[c] }));
          return { inputVals, result: val === null || val === undefined ? "—" : String(val) };
        });
        const allZero = rows.every(r => r.result === "0" || r.result === "0.00");
        if (!hint && allZero && referencedCols.length > 0)
          hint = "ℹ Все значения 0 — убедитесь, что названия колонок совпадают с регистром";
        setPreview({ rows, referencedCols: referencedCols.filter(c => availableCols.includes(c)), hint, total: baseRows.length });
      }
    } catch (e) {
      setPreviewError(e.message);
    }
  };

  const handleApply = () => {
    if (!field.name?.trim()) return;
    setApplied(true);
    setTimeout(() => setApplied(false), 2500);
    if (onApply) onApply();
  };

  return (
    <div style={{ border: "1px solid var(--color-border)", borderRadius: 6, padding: 10, marginBottom: 8 }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
        <input className="input" style={{ flex: 1 }} placeholder="Название поля (напр. Маржа)"
          value={field.name} onChange={e => { onChange({ name: e.target.value }); setApplied(false); }} />
        <div style={{ display: "flex", border: "1px solid var(--color-border)", borderRadius: 4, overflow: "hidden", flexShrink: 0 }}>
          <button type="button"
            style={{ padding: "0 10px", fontSize: 11, border: "none", borderRight: "1px solid var(--color-border)", cursor: "pointer",
              background: (field.mode ?? "column") === "column" ? "var(--color-accent)" : "var(--color-surface)",
              color: (field.mode ?? "column") === "column" ? "#fff" : "var(--color-text-secondary)" }}
            onClick={() => onChange({ mode: "column" })}
            title="SUM, AVG, MIN, MAX, COUNT, SUM_IF и др. агрегируют весь столбец">
            По столбцу
          </button>
          <button type="button"
            style={{ padding: "0 10px", fontSize: 11, border: "none", cursor: "pointer",
              background: (field.mode ?? "column") === "row" ? "var(--color-accent)" : "var(--color-surface)",
              color: (field.mode ?? "column") === "row" ? "#fff" : "var(--color-text-secondary)" }}
            onClick={() => onChange({ mode: "row" })}
            title="Каждая строка вычисляется независимо. SUM([x]) = значение x текущей строки">
            Построчно
          </button>
        </div>
        <button type="button" className="btn-ghost ch-icon-btn ch-icon-btn--danger" onClick={onRemove}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      {availableCols.length > 0 && (
        <div style={{ fontSize: 10, color: "var(--color-text-muted)", marginBottom: 4, fontFamily: "monospace", lineHeight: 1.6 }}>
          Доступные поля: {availableCols.map(c => `[${c}]`).join("  ")}
        </div>
      )}
      <textarea className="input ds-textarea" rows={2} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }}
        placeholder="[Revenue] - [Cost]"
        value={localExpr}
        onChange={e => handleExprChange(e.target.value)}
        onBlur={() => { clearTimeout(debounceRef.current); if (localExpr !== field.expression) onChange({ expression: localExpr }); }} />
      {previewError && (
        <div style={{ color: "var(--color-error, #F44336)", fontSize: 11, marginTop: 4 }}>
          Ошибка: {previewError}
        </div>
      )}
      {preview && (
        <div style={{ marginTop: 8 }}>
          {preview.scalar !== undefined ? (
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span style={{ fontSize: 22, fontWeight: 700, fontFamily: "monospace", color: "var(--color-accent)" }}>
                {preview.scalar}
              </span>
              <span style={{ fontSize: 10, color: "var(--color-text-muted)" }}>
                по {preview.total} строкам
              </span>
            </div>
          ) : (
            <>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, fontFamily: "monospace" }}>
                <thead>
                  <tr style={{ background: "var(--color-surface-2)" }}>
                    {preview.referencedCols.map(c => (
                      <th key={c} style={{ padding: "3px 6px", textAlign: "left", borderBottom: "1px solid var(--color-border)", color: "var(--color-text-muted)", fontWeight: 500 }}>[{c}]</th>
                    ))}
                    <th style={{ padding: "3px 6px", textAlign: "left", borderBottom: "1px solid var(--color-border)", color: "var(--color-accent)", fontWeight: 600 }}>
                      {field.name || "результат"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid var(--color-border)" }}>
                      {row.inputVals.map(({ col, val }) => (
                        <td key={col} style={{ padding: "3px 6px", color: "var(--color-text-secondary)" }}>{val === null || val === undefined ? "—" : String(val)}</td>
                      ))}
                      <td style={{ padding: "3px 6px", color: "var(--color-text-primary)", fontWeight: 600 }}>{row.result}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ fontSize: 10, color: "var(--color-text-muted)", marginTop: 3 }}>
                Показаны первые {preview.rows.length} из {preview.total} строк
              </div>
            </>
          )}
          {preview.hint && <div style={{ color: "#E67700", fontSize: 11, marginTop: 4 }}>{preview.hint}</div>}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "center" }}>
        <button type="button" className="btn-ghost" style={{ fontSize: 11 }} onClick={testExpression}
          disabled={!previewData?.rows?.length || !localExpr}>
          Проверить выражение
        </button>
        <button type="button" className="btn-secondary" style={{ fontSize: 11 }} onClick={handleApply}
          disabled={!field.name?.trim() || !field.expression?.trim()}
          title="Применить имя поля — оно появится в списках выбора раздела 2">
          {applied ? "✓ Применено" : "Применить поле"}
        </button>
      </div>
      {!previewData?.rows?.length && (
        <div style={{ fontSize: 10, color: "var(--color-text-muted)", marginTop: 4 }}>
          Выберите датасет для проверки выражения на реальных данных
        </div>
      )}
    </div>
  );
}

function ComputedFieldsSection({ config, setConfig, cols, previewData }) {
  const fields = config.computed_fields || [];

  const addField = () => {
    setConfig(p => ({ ...p, computed_fields: [...(p.computed_fields || []), { name: "", expression: "", mode: "column" }] }));
  };

  const updateField = (i, patch) => {
    setConfig(p => ({ ...p, computed_fields: p.computed_fields.map((f, idx) => idx === i ? { ...f, ...patch } : f) }));
  };

  const removeField = (i) => {
    setConfig(p => ({ ...p, computed_fields: p.computed_fields.filter((_, idx) => idx !== i) }));
  };

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        3 — Вычисляемые поля
        <FaqTooltip scrollable text={"Синтаксис: [Колонка], 'строка', 123, true/false\n\n▸ Режим вычисления (переключатель у каждого поля)\n  По столбцу — агрегатные функции (SUM, AVG, MIN,\n  MAX, COUNT, SUM_IF и др.) работают по всему\n  датасету. Результат одинаков для каждой строки.\n  Пример: [x] / SUM([x]) — доля от итога.\n\n  Построчно — каждая строка вычисляется независимо.\n  SUM([x]) = значение x текущей строки.\n  SUM_IF([x], cond) = x если cond, иначе 0.\n  Используй с sum/avg/count на оси Y чарта.\n\n▸ Операторы\n  + - * / % ^       арифметика\n  = != > < >= <=    сравнение\n  AND  OR  NOT\n  [X] IN ('a', 'b', 'c')\n  [X] BETWEEN 10 AND 100\n\n▸ Условия\n  IF(усл, да, нет)\n  CASE WHEN [X]>0 THEN 'плюс'\n       WHEN [X]<0 THEN 'минус'\n       ELSE '0' END\n  ISNULL([П])  IFNULL([П], 0)\n  NULLIF([X], 0)\n\n▸ Агрегаты (поведение зависит от режима)\n  SUM([x])                        — сумма\n  AVG([x])                        — среднее\n  MIN([x])  MAX([x])              — мин / макс\n  COUNT([x])                      — кол-во непустых\n  SUM_IF([x], [тип]='A')          — сумма с условием\n  COUNT_IF([статус]='Активный')   — счёт с условием\n  AVG_IF([x], [тип]='A')          — среднее с условием\n  MIN_IF([x], [тип]='A')          — мин с условием\n  MAX_IF([x], [тип]='A')          — макс с условием\n\n▸ Математика — базовая\n  ABS(x)           — модуль\n  ROUND(x)         — округление до целого\n  ROUND(x, n)      — округление до n знаков\n  FLOOR(x)         — округление вниз\n  CEILING(x)       — округление вверх\n  TRUNC(x)         — отбросить дробь\n  SQRT(x)          — квадратный корень\n  CBRT(x)          — кубический корень\n  POWER(x, n)      — x в степени n\n  SIGN(x)          — знак (-1, 0, 1)\n  MOD(x, n)        — остаток от деления\n  DIV(x, n)        — целочисленное деление\n  GCD(a, b)        — наибольший общий делитель\n  LCM(a, b)        — наименьшее общее кратное\n  CLAMP(x, lo, hi) — ограничить диапазон\n  GREATEST(a, b, …)— максимум из аргументов\n  LEAST(a, b, …)   — минимум из аргументов\n  ZN(x)            — null → 0\n  RAND()           — случайное число 0–1\n\n▸ Математика — экспонента / логарифм\n  EXP(x)           — e^x\n  LN(x)            — натуральный логарифм\n  LOG(x)           — ln(x)\n  LOG(x, base)     — логарифм по основанию\n  LOG2(x)          — логарифм по основанию 2\n  LOG10(x)         — логарифм по основанию 10\n  PI()             — число π\n  E()              — число e\n\n▸ Математика — тригонометрия\n  SIN(x)  COS(x)  TAN(x)    — радианы\n  ASIN(x) ACOS(x) ATAN(x)\n  ATAN2(y, x)      — угол вектора\n  SINH(x) COSH(x) TANH(x)   — гиперб.\n  HYPOT(a, b)      — √(a²+b²)\n  DEGREES(x)       — радианы → градусы\n  RADIANS(x)       — градусы → радианы\n\n▸ Строки\n  UPPER(x)  LOWER(x)  LEN(x)\n  TRIM(x)  LTRIM(x)  RTRIM(x)\n  LEFT(x,n)  RIGHT(x,n)  MID(x,pos,n)\n  CONCAT(a, b, …)\n  REPLACE(x, old, new)\n  FIND(x, sub)       — позиция (0=нет)\n  SPLIT(x, delim, n) — n-я часть (с 1)\n  CONTAINS(x, sub)\n  STARTSWITH(x, sub)  ENDSWITH(x, sub)\n  ICONTAINS / ISTARTSWITH / IENDSWITH\n  SPACE(n)           — n пробелов\n\n▸ Даты\n  TODAY()  NOW()\n  DATE([Д])  YEAR([Д])  MONTH([Д])\n  DAY([Д])  HOUR([Д])  MINUTE([Д])\n  SECOND([Д])  QUARTER([Д])\n  WEEK([Д])  DAYOFWEEK([Д])\n  DATEADD([Д], n, 'DAY'|'MONTH'|'YEAR')\n  DATEPART('YEAR'|'MONTH'|'DAY'|'HOUR'|'QUARTER', [Д])\n  DATETRUNC('YEAR'|'MONTH', [Д])\n\n▸ Преобразование типов\n  INT(x)  FLOAT(x)  STR(x)  BOOL(x)"} />
      </div>
      <span className="ch-field-hint">
        Поля с заполненным именем сразу появляются в выпадающих списках раздела 2 — нажмите «Применить поле» для подтверждения.
      </span>

      {fields.map((field, i) => (
        <ComputedFieldRow key={i} field={field} fieldIndex={i} allFields={fields} previewData={previewData}
          onChange={patch => updateField(i, patch)}
          onRemove={() => removeField(i)}
          onApply={() => {}} />
      ))}

      <button type="button" className="btn-ghost" style={{ alignSelf: "flex-start" }} onClick={addField}>
        + Добавить вычисляемое поле
      </button>
    </div>
  );
}

/* ─── Hierarchy Section ──────────────────────────────────────── */

function HierarchySection({ config, setConfig, cols }) {
  const hierarchy = config.hierarchy || { fields: [] };
  const fields = hierarchy.fields || [];

  const getColName = (c) => (typeof c === "object" ? c.name : c);

  const addLevel = () => {
    const colNames = cols.map(getColName);
    const available = colNames.filter(n => !fields.includes(n));
    if (!available.length) return;
    setConfig(p => ({ ...p, hierarchy: { ...p.hierarchy, fields: [...fields, available[0]] } }));
  };

  const updateLevel = (i, val) => {
    setConfig(p => ({ ...p, hierarchy: { ...p.hierarchy, fields: fields.map((f, idx) => idx === i ? val : f) } }));
  };

  const removeLevel = (i) => {
    setConfig(p => ({ ...p, hierarchy: { ...p.hierarchy, fields: fields.filter((_, idx) => idx !== i) } }));
  };

  const moveUp = (i) => {
    if (i === 0) return;
    const next = [...fields];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    setConfig(p => ({ ...p, hierarchy: { ...p.hierarchy, fields: next } }));
  };

  const moveDown = (i) => {
    if (i >= fields.length - 1) return;
    const next = [...fields];
    [next[i], next[i + 1]] = [next[i + 1], next[i]];
    setConfig(p => ({ ...p, hierarchy: { ...p.hierarchy, fields: next } }));
  };

  const isDrillEnabled = fields.length > 1;

  return (
    <div className="ch-section">
      <div className="ch-section-divider" />
      <div className="ch-section-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        8 — Иерархия и Drill-Down
        <FaqTooltip text={"Позволяет «провалиться» в детализацию по клику на сегмент.\n\nПример: Год → Квартал → Месяц\nПример: Регион → Город → Магазин\n\nДобавьте 2+ уровня — кнопка drill-down появится автоматически.\nКлик по сегменту показывает данные следующего уровня.\nВерхние хлебные крошки позволяют вернуться назад.\n\nРаботает для Bar и Pie чартов"} />
      </div>
      {isDrillEnabled && (
        <span className="ch-field-hint" style={{ color: "var(--color-accent)" }}>
          Drill-down активен: кликните по сегменту чарта для провала в следующий уровень
        </span>
      )}

      {fields.map((f, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
          <span style={{ color: "var(--color-text-muted)", fontSize: 12, width: 20, textAlign: "right" }}>{i + 1}</span>
          <select className="select" style={{ flex: 1 }} value={f}
            onChange={e => updateLevel(i, e.target.value)}>
            {cols.map((c, ci) => <option key={ci} value={getColName(c)}>{getColName(c)}</option>)}
          </select>
          <button type="button" className="btn-ghost" style={{ padding: "2px 6px" }} onClick={() => moveUp(i)} disabled={i === 0} title="Выше">↑</button>
          <button type="button" className="btn-ghost" style={{ padding: "2px 6px" }} onClick={() => moveDown(i)} disabled={i >= fields.length - 1} title="Ниже">↓</button>
          <button type="button" className="btn-ghost ch-icon-btn ch-icon-btn--danger" onClick={() => removeLevel(i)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      ))}

      {fields.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--color-text-muted)", marginBottom: 4 }}>
          {fields.join(" → ")}
        </div>
      )}

      <button type="button" className="btn-ghost" style={{ alignSelf: "flex-start" }} onClick={addLevel} disabled={!cols.length}>
        + Добавить уровень
      </button>
    </div>
  );
}
