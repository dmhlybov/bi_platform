/**
 * Страница «Дашборды»: список дашбордов, просмотр и настройки дашборда.
 */
import { useState, useEffect, useRef, memo } from "react";
import { createPortal } from "react-dom";
import ReactGridLayout from "react-grid-layout/legacy";

/** Измеряет ширину DOM-элемента по ref и обновляет при ресайзе окна. */
function useContainerWidth(ref) {
    const [width, setWidth] = useState(960);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const measure = () => setWidth(el.getBoundingClientRect().width);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return width;
}
import * as api from "../api/index.js";
import { emptyChartMapping, emptyChartFilters, emptyFilterItem } from "../constants.js";
import {
    ChartRenderer,
    ChartCardTitle,
    DataTable,
    SkeletonGrid,
    Pagination,
} from "../components/index.js";

const PAGE_SIZE = 20;

export function DashboardsPage({ ctx }) {
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);

    const filteredBySearch = search.trim()
        ? ctx.filteredDashboards.filter((d) => d.name.toLowerCase().includes(search.toLowerCase()))
        : ctx.filteredDashboards;

    const totalPages = Math.max(1, Math.ceil(filteredBySearch.length / PAGE_SIZE));
    const visibleDashboards = filteredBySearch.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    // Сбрасываем страницу при изменении поиска или фильтра
    useEffect(() => { setPage(1); }, [search, ctx.dashboardTagFilter]);

    const { dashboardsLoading, dashboardsError, loadDashboards: retry } = ctx;

    return (
        <section className={ctx.selectedDashboardId ? "dashboard-layout-wrapper" : "db-list-page"}>
            {!ctx.selectedDashboardId ? (
                <>
                    {/* ── Header ── */}
                    <div className="db-list-header">
                        <h1 className="db-list-title">Дашборды</h1>
                        <div className="db-list-header-actions">
                            <button type="button" className="btn-ghost db-refresh-btn" onClick={ctx.loadDashboards} title="Обновить список">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                                </svg>
                                Обновить
                            </button>
                            {ctx.isAdmin && (
                                <button type="button" className="btn-primary" onClick={() => ctx.setShowCreateDashboardModal(true)}>
                                    + Создать дашборд
                                </button>
                            )}
                        </div>
                    </div>

                    {/* ── Tag filter ── */}
                    {ctx.dashboardTagsList.length > 0 && (
                        <div className="db-tag-filter">
                            <button
                                type="button"
                                className={`badge db-tag-badge${!ctx.dashboardTagFilter ? " db-tag-badge--active" : ""}`}
                                onClick={() => ctx.setDashboardTagFilter("")}
                            >
                                Все
                            </button>
                            {ctx.dashboardTagsList.map((tag) => (
                                <button
                                    key={tag}
                                    type="button"
                                    className={`badge db-tag-badge${ctx.dashboardTagFilter === tag ? " db-tag-badge--active" : ""}`}
                                    onClick={() => ctx.setDashboardTagFilter(ctx.dashboardTagFilter === tag ? "" : tag)}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>
                    )}

                    <input
                        className="input ch-search-input"
                        type="search"
                        placeholder="Поиск по названию…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />

                    {/* ── Card grid ── */}
                    {dashboardsLoading ? (
                        <SkeletonGrid count={4} height="110px" />
                    ) : dashboardsError ? (
                        <div className="ch-empty">
                            <div className="ch-empty-icon">⚠️</div>
                            <div className="ch-empty-title">Ошибка загрузки</div>
                            <div className="ch-empty-sub">{dashboardsError}</div>
                            <button type="button" className="btn-primary" onClick={retry}>Повторить</button>
                        </div>
                    ) : visibleDashboards.length > 0 ? (
                        <>
                        <div className="db-grid">
                            {visibleDashboards.map((item) => (
                                <div
                                    key={item.id}
                                    className="card db-card"
                                    onClick={() => ctx.setSelectedDashboardId(item.id)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.setSelectedDashboardId(item.id); } }}
                                >
                                    <div className="db-card-top">
                                        {item.public_token && (
                                            <span className="badge badge--accent db-card-public-badge">
                                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>
                                                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
                                                </svg>
                                                Публичный
                                            </span>
                                        )}
                                        <h3 className="db-card-name">{item.name}</h3>
                                        {item.description && (
                                            <p className="db-card-description">{item.description}</p>
                                        )}
                                        {item.charts?.length != null && (
                                            <p className="db-card-meta">{item.charts.length} {item.charts.length === 1 ? "график" : item.charts.length < 5 ? "графика" : "графиков"}</p>
                                        )}
                                        {(item.tags || []).length > 0 && (
                                            <div className="db-card-tags">
                                                {(item.tags || []).map((tag) => (
                                                    <span key={tag} className="badge badge--default">{tag}</span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <div className="db-card-actions" onClick={(e) => e.stopPropagation()}>
                                        <button
                                            type="button"
                                            className="db-card-btn"
                                            data-tooltip="Открыть"
                                            onClick={(e) => { e.stopPropagation(); ctx.setSelectedDashboardId(item.id); }}
                                        >
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                                            </svg>
                                        </button>
                                        {ctx.isAdmin && (
                                            <>
                                                <button
                                                    type="button"
                                                    className="db-card-btn"
                                                    data-tooltip="Копировать"
                                                    onClick={(e) => { e.stopPropagation(); ctx.duplicateDashboard(item.id); }}
                                                >
                                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                                                    </svg>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="db-card-btn"
                                                    data-tooltip="Настройки"
                                                    onClick={(e) => { e.stopPropagation(); ctx.setSelectedDashboardId(item.id); ctx.setDashboardRightOpen(true); }}
                                                >
                                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                        <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                                                    </svg>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="db-card-btn db-card-btn--danger"
                                                    data-tooltip="Удалить"
                                                    onClick={(e) => { e.stopPropagation(); ctx.deleteDashboard(item.id); }}
                                                >
                                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                        <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                                                    </svg>
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                        <Pagination page={page} totalPages={totalPages} onPrev={() => setPage((p) => p - 1)} onNext={() => setPage((p) => p + 1)} />
                        </>
                    ) : (
                        /* ── Empty state ── */
                        <div className="db-empty">
                            <div className="db-empty-icon">
                                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
                                    <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
                                </svg>
                            </div>
                            <p className="db-empty-title">
                                {ctx.dashboardTagFilter
                                    ? `Нет дашбордов с тегом «${ctx.dashboardTagFilter}»`
                                    : "Дашборды не найдены"}
                            </p>
                            <p className="db-empty-sub">
                                {ctx.dashboardTagFilter
                                    ? "Попробуйте другой тег или сбросьте фильтр"
                                    : ctx.isAdmin
                                    ? "Создайте первый дашборд чтобы начать работу"
                                    : "У вас пока нет доступных дашбордов"}
                            </p>
                            {ctx.isAdmin && !ctx.dashboardTagFilter && (
                                <button type="button" className="btn-primary" onClick={() => ctx.setShowCreateDashboardModal(true)}>
                                    + Создать дашборд
                                </button>
                            )}
                        </div>
                    )}

                    {/* ── Create modal ── */}
                    {ctx.showCreateDashboardModal && createPortal(
                        <div className="db-modal-overlay" onClick={() => ctx.setShowCreateDashboardModal(false)}>
                            <div className="card db-modal" onClick={(e) => e.stopPropagation()}>
                                <div className="db-modal-header">
                                    <h2 className="db-modal-title">Новый дашборд</h2>
                                    <button type="button" className="db-modal-close" onClick={() => ctx.setShowCreateDashboardModal(false)} aria-label="Закрыть">
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                                        </svg>
                                    </button>
                                </div>
                                <form className="db-modal-form" onSubmit={ctx.createDashboard}>
                                    <label className="db-modal-field">
                                        <span className="db-modal-label">Название</span>
                                        <input
                                            className="input"
                                            name="name"
                                            placeholder="Мой дашборд"
                                            value={ctx.dashboardCreateForm.name}
                                            onChange={(e) => ctx.setDashboardCreateForm((prev) => ({ ...prev, name: e.target.value }))}
                                            autoFocus
                                        />
                                    </label>
                                    <label className="db-modal-field">
                                        <span className="db-modal-label">Описание <span style={{ fontWeight: 400, opacity: 0.6 }}>(необязательно)</span></span>
                                        <input
                                            className="input"
                                            name="description"
                                            placeholder="Краткое описание дашборда"
                                            value={ctx.dashboardCreateForm.description}
                                            onChange={(e) => ctx.setDashboardCreateForm((prev) => ({ ...prev, description: e.target.value }))}
                                        />
                                    </label>
                                    <label className="db-toggle-row">
                                        <span className="db-modal-label">Публичный доступ</span>
                                        <label className="db-toggle">
                                            <input
                                                type="checkbox"
                                                name="is_public"
                                                checked={ctx.dashboardCreateForm.isPublic}
                                                onChange={(e) => ctx.setDashboardCreateForm((prev) => ({ ...prev, isPublic: e.target.checked }))}
                                            />
                                            <span className="db-toggle-track"><span className="db-toggle-thumb" /></span>
                                        </label>
                                    </label>
                                    <div className="db-modal-actions">
                                        <button type="button" className="btn-ghost" onClick={() => ctx.setShowCreateDashboardModal(false)}>Отмена</button>
                                        <button type="submit" className="btn-primary">Создать</button>
                                    </div>
                                </form>
                            </div>
                        </div>,
                        document.body
                    )}
                </>
            ) : (() => {
                const canEdit = ctx.isAdmin ||
                    ctx.dashboardAccess.some((a) => a.user_id === ctx.currentUser?.id && a.role === "editor");
                const ds = ctx.dashboardDisplaySettings || {};
                const themeAttr = ds.theme && ds.theme !== "auto" ? ds.theme : undefined;
                return (
                    <div className="dashboard-layout" {...(themeAttr ? { "data-theme": themeAttr } : {})}>
                        <div className="dashboard-main">
                            {!ds.hideHeader && (
                                <div className="dashboard-header">
                                    <button type="button" onClick={() => ctx.setSelectedDashboardId("")}>← К списку</button>
                                    <h2>{ctx.dashboardMySettings?.personal_name || ctx.selectedDashboard?.name}</h2>
                                    <div className="dashboard-header-actions">
                                        <button type="button" onClick={() => ctx.loadAllChartsData(true)} title="Обновить данные графиков">
                                            ↻ Загрузить данные
                                        </button>
                                        {ctx.isAdmin && (
                                            <button type="button" onClick={() => ctx.setDashboardRightOpen((v) => !v)} title="Настройки">
                                                ⚙ Настройки
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                            <DashboardChartGrid ctx={ctx} canEdit={canEdit} />
                        </div>
                        {ds.hideHeader && ctx.isAdmin && createPortal(
                            <button
                                type="button"
                                className="dashboard-kiosk-settings-btn"
                                onClick={() => ctx.setDashboardRightOpen((v) => !v)}
                                title="Настройки дашборда"
                            >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                                </svg>
                            </button>,
                            document.body
                        )}
                        {ctx.isAdmin && ctx.dashboardRightOpen && createPortal(
                            <>
                                <div
                                    className="dashboard-right-backdrop"
                                    onClick={() => ctx.setDashboardRightOpen(false)}
                                />
                                <DashboardSettingsPanel ctx={ctx} canEdit={canEdit} />
                            </>,
                            document.body
                        )}
                    </div>
                );
            })()}
        </section>
    );
}

/** Карточка чарта (без dnd — drag управляется react-grid-layout). */
const ChartCard = memo(function ChartCard({ chart, ctx, canEdit }) {
    const chartIdStr = String(chart.id);
    const pref = ctx.chartPreferences[chartIdStr];
    const displayName = (pref?.display_name != null && pref.display_name !== "") ? pref.display_name : chart.name;
    const bodyRef = useRef(null);
    const [bodyHeight, setBodyHeight] = useState(300);

    useEffect(() => {
        const el = bodyRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([entry]) => {
            const h = Math.round(entry.contentRect.height);
            if (h > 0) setBodyHeight(h);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    return (
        <div className="dashboard-chart-card" onClick={(e) => e.stopPropagation()}>
            <div className="dashboard-chart-card-header">
                <ChartCardTitle
                    value={displayName}
                    onSave={(name) => ctx.setChartDisplayName(chart.id, name)}
                />
                <div className="dashboard-chart-card-actions">
                    {canEdit && (
                        <span
                            className="dnd-handle dashboard-chart-drag-handle"
                            data-tooltip="Перетащить"
                        >
                            ⠿
                        </span>
                    )}
                    {ctx.isAdmin && (
                        <button
                            type="button"
                            className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                            data-tooltip="Убрать с дашборда"
                            onClick={(e) => {
                                e.stopPropagation();
                                ctx.removeDashboardChart(chart.id);
                            }}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
                            </svg>
                        </button>
                    )}
                </div>
            </div>
            <div className="dashboard-chart-card-body" ref={bodyRef}>
                <ChartRenderer
                    chart={{
                        ...chart,
                        name: displayName,
                        label_overrides: chart.instance_filters?.label_overrides,
                        color_overrides: chart.instance_filters?.color_overrides,
                        sort_order: chart.instance_filters?.sort_order,
                    }}
                    data={ctx.chartDataMap[chartIdStr]}
                    chartHeight={bodyHeight}
                />
            </div>
        </div>
    );
}, (prev, next) => {
    const id = String(prev.chart.id);
    return (
        prev.chart === next.chart &&
        prev.canEdit === next.canEdit &&
        prev.ctx.isAdmin === next.ctx.isAdmin &&
        prev.ctx.chartDataMap[id] === next.ctx.chartDataMap[id] &&
        prev.ctx.chartPreferences[id] === next.ctx.chartPreferences[id]
    );
});

/** Строит начальный layout для чартов, у которых нет сохранённой позиции.
 * rglVersion=1: старый формат — RGL использовал defaults rowHeight=150,margin=10 (props игнорировались).
 * rglVersion=2+: новый формат с legacy import, rowHeight=40,margin=16. */
function buildDefaultLayout(charts, savedLayout, colsPreset = 3, rglVersion = 1) {
    const layoutMap = {};
    // v1→v2 migration: per-row ratio ≈ 160/56 ≈ 2.86, round to 3
    const hMult = rglVersion >= 2 ? 1 : 3;
    (savedLayout || []).forEach((item) => {
        const h = Math.max(1, Math.round(item.h * hMult));
        // eslint-disable-next-line no-unused-vars
        const { minH: _drop, ...rest } = item;
        layoutMap[item.i] = { ...rest, h, minH: 1 };
    });
    const cols = Math.max(1, Math.min(3, colsPreset));
    const w = 12 / cols;
    return charts.map((chart, idx) => {
        const key = String(chart.id);
        if (layoutMap[key]) return layoutMap[key];
        return { i: key, x: (idx % cols) * w, y: Math.floor(idx / cols) * 8, w, h: 8, minH: 1 };
    });
}

/** Сетка чартов с свободным изменением размера и позиции (react-grid-layout). */
function DashboardChartGrid({ ctx, canEdit }) {
    const [showAddModal, setShowAddModal] = useState(false);
    const wrapperRef = useRef(null);
    const gridWidth = useContainerWidth(wrapperRef);

    const charts = ctx.orderedCharts;
    const savedLayout = ctx.selectedDashboard?.layout?.grid_layout;
    const colsPreset = ctx.selectedDashboard?.layout?.cols_preset || 3;
    const rglVersion = ctx.selectedDashboard?.layout?.rglVersion || 1;
    const layout = buildDefaultLayout(charts, savedLayout, colsPreset, rglVersion);

    const handleChange = (newLayout) => {
        ctx.saveGridLayout(newLayout);
    };

    return (
        <>
            {charts.length === 0 ? (
                <div className="dashboard-empty-state">
                    <p>Нет графиков.</p>
                    {canEdit && (
                        <button
                            type="button"
                            className="dashboard-add-chart-btn"
                            style={{ marginTop: 16, maxWidth: 360 }}
                            onClick={() => setShowAddModal(true)}
                        >
                            + Добавить первый график
                        </button>
                    )}
                </div>
            ) : (
                <div ref={wrapperRef} style={{ width: "100%" }}>
                    <ReactGridLayout
                        width={gridWidth}
                        layout={layout}
                        cols={12}
                        rowHeight={40}
                        margin={[16, 16]}
                        containerPadding={[0, 0]}
                        draggableHandle=".dashboard-chart-drag-handle"
                        isDraggable={canEdit}
                        isResizable={canEdit}
                        onDragStop={handleChange}
                        onResizeStop={handleChange}
                    >
                        {charts.map((chart) => (
                            <div key={String(chart.id)} className="dashboard-chart-grid-item">
                                <ChartCard chart={chart} ctx={ctx} canEdit={canEdit} />
                            </div>
                        ))}
                    </ReactGridLayout>
                </div>
            )}

            {canEdit && charts.length > 0 && (
                <button
                    type="button"
                    className="dashboard-add-chart-btn"
                    onClick={() => setShowAddModal(true)}
                >
                    + Добавить график
                </button>
            )}

            {showAddModal && (
                <AddChartModal
                    ctx={ctx}
                    onClose={() => setShowAddModal(false)}
                />
            )}
        </>
    );
}

/** Правая панель настроек дашборда (общие, доступ, графики). */
const CHART_TYPE_LABELS = {
    line: "Линейный",
    bar: "Столбчатый",
    horizontal_bar: "Столбч. гориз.",
    area: "Площадь",
    scatter: "Точечный",
    composed: "Комбинированный",
    pie: "Круговая",
    funnel: "Воронка",
    wordcloud: "Облако слов",
    table: "Таблица",
    metric: "Метрика",
};

function DashboardSettingsPanel({ ctx, canEdit }) {
    // Если «Доступ» недоступен — показать «Общие»
    const tab = ctx.settingsTab === "access" && !canEdit ? "general" : ctx.settingsTab;
    // Вкладка «Графики» убрана — если вдруг осталась в стейте, показать «Общие»
    const activeTab = tab === "charts" ? "general" : tab;

    return (
        <div className="dashboard-right">
            <div className="dashboard-right-header">
                <h2>Настройки</h2>
                <button
                    type="button"
                    className="dashboard-right-close"
                    onClick={() => ctx.setDashboardRightOpen(false)}
                    aria-label="Закрыть"
                >✕</button>
            </div>

            <div className="settings-tabs">
                <button
                    type="button"
                    className={activeTab === "general" ? "active" : ""}
                    onClick={() => ctx.setSettingsTab("general")}
                >Общие</button>
                {canEdit && (
                    <button
                        type="button"
                        className={activeTab === "access" ? "active" : ""}
                        onClick={() => ctx.setSettingsTab("access")}
                    >Доступ</button>
                )}
                <button
                    type="button"
                    className={activeTab === "display" ? "active" : ""}
                    onClick={() => ctx.setSettingsTab("display")}
                >Вид</button>
            </div>

            <div className="dashboard-right-panel">
                {activeTab === "general" && (
                    <SettingsTabGeneral ctx={ctx} canEdit={canEdit} />
                )}
                {activeTab === "access" && canEdit && (
                    <SettingsTabAccess ctx={ctx} />
                )}
                {activeTab === "display" && (
                    <SettingsTabDisplay ctx={ctx} canEdit={canEdit} />
                )}
            </div>
        </div>
    );
}

const FILTER_OP_LABELS = {
    eq: "равно",
    ne: "не равно",
    gt: "больше",
    gte: "больше или равно",
    lt: "меньше",
    lte: "меньше или равно",
    between: "в диапазоне",
    in: "входит в список",
    not_in: "не входит",
    is_null: "пусто",
    not_null: "не пусто",
};

/** Персональные настройки дашборда — для всех ролей. */
function MySettingsSection({ ctx }) {
    const [localName, setLocalName] = useState(ctx.dashboardMySettings?.personal_name || "");

    useEffect(() => {
        setLocalName(ctx.dashboardMySettings?.personal_name || "");
    }, [ctx.dashboardMySettings?.personal_name]);

    const handleSubmit = (e) => {
        e.preventDefault();
        ctx.saveDashboardMySettings({ personal_name: localName.trim() || null });
    };

    return (
        <div className="dsh-settings-section">
            <div>
                <div className="dsh-settings-section-title">Моё название</div>
                <div className="dsh-settings-section-hint">Видно только вам — не меняет название для других</div>
            </div>
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <input
                    className="input"
                    value={localName}
                    onChange={(e) => setLocalName(e.target.value)}
                    placeholder={ctx.selectedDashboard?.name || "Персональное название…"}
                />
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <button type="submit" className="btn-secondary" style={{ alignSelf: "flex-start" }}>Сохранить</button>
                    {localName && (
                        <button
                            type="button"
                            className="btn-ghost"
                            style={{ alignSelf: "flex-start" }}
                            onClick={() => { setLocalName(""); ctx.saveDashboardMySettings({ personal_name: null }); }}
                        >Сбросить</button>
                    )}
                </div>
            </form>
        </div>
    );
}

/** Вкладка «Общие»: название (canEdit), глобальные фильтры (все). */
function SettingsTabGeneral({ ctx, canEdit }) {
    if (!ctx.selectedDashboard) {
        return <div className="settings-tab-pane"><p className="empty">Выберите дашборд</p></div>;
    }

    return (
        <div className="settings-tab-pane">
            {/* Моё название — для всех ролей */}
            <MySettingsSection ctx={ctx} />

            {/* Название + описание — только для editor/admin */}
            {canEdit && (
                <div className="dsh-settings-section">
                    <div>
                        <div className="dsh-settings-section-title">Название дашборда</div>
                        <div className="dsh-settings-section-hint">Отображается для всех пользователей</div>
                    </div>
                    <form onSubmit={ctx.updateDashboard} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <input
                            className="input"
                            value={ctx.dashboardForm.name}
                            onChange={(e) => ctx.setDashboardForm((prev) => ({ ...prev, name: e.target.value }))}
                            placeholder="Название"
                        />
                        <textarea
                            className="input"
                            rows={3}
                            style={{ resize: "vertical", fontFamily: "inherit" }}
                            value={ctx.dashboardForm.description || ""}
                            onChange={(e) => ctx.setDashboardForm((prev) => ({ ...prev, description: e.target.value }))}
                            placeholder="Описание дашборда (необязательно)…"
                        />
                        <button type="submit" className="btn-secondary" style={{ alignSelf: "flex-start" }}>Сохранить</button>
                    </form>
                </div>
            )}

            {/* Фильтры дашборда — видят все */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Глобальные фильтры</div>
                    <div className="dsh-settings-section-hint">Применяются ко всем графикам дашборда</div>
                </div>

                {/* Активные фильтры */}
                {(ctx.selectedDashboard.filters || []).length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {ctx.selectedDashboard.filters.map((filter) => (
                            <div key={filter.id} className="dsh-access-row">
                                <div className="dsh-access-row-info">
                                    <div className="dsh-access-row-name" style={{ fontSize: "var(--text-xs)", fontFamily: "monospace" }}>
                                        {api.formatFilterGroup(filter.definition)}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                                    onClick={() => ctx.removeDashboardFilter(filter.id)}
                                    title="Удалить фильтр"
                                >✕</button>
                            </div>
                        ))}
                    </div>
                )}

                {/* Конструктор нового фильтра */}
                <form onSubmit={ctx.addDashboardFilter} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {/* Условия */}
                    {ctx.dashboardFilters.items.map((item, index) => (
                        <div key={`df-${index}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                                <div style={{ display: "flex", flexDirection: "column", flex: "1 1 80px", minWidth: 60, gap: 2 }}>
                                    <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Поле</label>
                                    <input
                                        className="input"
                                        placeholder="название_колонки"
                                        value={item.field}
                                        onChange={(e) => ctx.updateDashboardFilterItem(index, "field", e.target.value)}
                                    />
                                </div>
                                <div style={{ display: "flex", flexDirection: "column", flex: "1 1 100px", minWidth: 80, gap: 2 }}>
                                    <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Условие</label>
                                    <select
                                        className="select"
                                        value={item.op}
                                        onChange={(e) => ctx.updateDashboardFilterItem(index, "op", e.target.value)}
                                    >
                                        {Object.entries(FILTER_OP_LABELS).map(([val, label]) => (
                                            <option key={val} value={val}>{label}</option>
                                        ))}
                                    </select>
                                </div>
                                {item.op !== "is_null" && item.op !== "not_null" && (
                                    <div style={{ display: "flex", flexDirection: "column", flex: "1 1 80px", minWidth: 60, gap: 2 }}>
                                        <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Значение</label>
                                        <input
                                            className="input"
                                            placeholder="значение"
                                            value={item.value}
                                            onChange={(e) => ctx.updateDashboardFilterItem(index, "value", e.target.value)}
                                        />
                                    </div>
                                )}
                                {item.op === "between" && (
                                    <div style={{ display: "flex", flexDirection: "column", flex: "1 1 60px", minWidth: 50, gap: 2 }}>
                                        <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>До</label>
                                        <input
                                            className="input"
                                            placeholder="до"
                                            value={item.valueTo}
                                            onChange={(e) => ctx.updateDashboardFilterItem(index, "valueTo", e.target.value)}
                                        />
                                    </div>
                                )}
                                <button
                                    type="button"
                                    className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                                    style={{ marginTop: 18 }}
                                    onClick={() => ctx.removeDashboardFilterItem(index)}
                                >✕</button>
                            </div>
                        </div>
                    ))}

                    {ctx.dashboardFilters.items.length > 1 && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }}>Логика:</span>
                            <div className="filter-logic-toggle">
                                <button
                                    type="button"
                                    className={ctx.dashboardFilters.logic === "and" ? "active" : ""}
                                    onClick={() => ctx.setDashboardFilters((prev) => ({ ...prev, logic: "and" }))}
                                >Все условия</button>
                                <button
                                    type="button"
                                    className={ctx.dashboardFilters.logic === "or" ? "active" : ""}
                                    onClick={() => ctx.setDashboardFilters((prev) => ({ ...prev, logic: "or" }))}
                                >Любое</button>
                            </div>
                            <input type="hidden" name="dashboard_filter_logic" value={ctx.dashboardFilters.logic} />
                        </div>
                    )}

                    <div style={{ display: "flex", gap: 8 }}>
                        <button type="button" className="btn-ghost" onClick={ctx.addDashboardFilterItem}>
                            + Добавить условие
                        </button>
                        {ctx.dashboardFilters.items.length > 0 && (
                            <button type="submit" className="btn-secondary">
                                Применить
                            </button>
                        )}
                    </div>
                </form>
            </div>
        </div>
    );
}

/** Вкладка «Доступ»: публичная ссылка, пользователи, теги. */
function SettingsTabAccess({ ctx }) {
    if (!ctx.selectedDashboard) {
        return <div className="settings-tab-pane"><p className="empty">Выберите дашборд</p></div>;
    }
    return (
        <div className="settings-tab-pane">
            {/* Публичная ссылка */}
            {ctx.isAdmin && (
                <div className="dsh-settings-section">
                    <div className="dsh-settings-section-title">Публичный доступ</div>
                    <div className="dsh-settings-toggle-row">
                        <span className="dsh-settings-toggle-label">
                            {ctx.selectedDashboard.public_token ? "Ссылка активна" : "Ссылка отключена"}
                        </span>
                        <button
                            type="button"
                            className={ctx.selectedDashboard.public_token ? "btn-secondary" : "btn-primary"}
                            onClick={() => ctx.togglePublicDashboard(ctx.selectedDashboard.id, !ctx.selectedDashboard.public_token)}
                        >
                            {ctx.selectedDashboard.public_token ? "Отозвать" : "Создать ссылку"}
                        </button>
                    </div>
                    {ctx.publicLink && (
                        <div
                            className="dsh-public-link-box"
                            onClick={ctx.copyPublicLink}
                            title="Нажмите, чтобы скопировать"
                            style={{ cursor: "pointer" }}
                        >
                            <span className="dsh-public-link-text">{ctx.publicLink}</span>
                            <span style={{ flexShrink: 0, fontSize: "var(--text-xs)", color: "var(--color-accent)", fontWeight: 500 }}>Скопировать</span>
                        </div>
                    )}
                </div>
            )}

            {/* Встраивание */}
            {ctx.isAdmin && ctx.selectedDashboard?.public_token && (
                <div className="dsh-settings-section">
                    <div>
                        <div className="dsh-settings-section-title">Встраивание (iframe)</div>
                        <div className="dsh-settings-section-hint">Вставьте код на любую страницу</div>
                    </div>
                    <div
                        className="dsh-public-link-box"
                        style={{ cursor: "pointer", fontFamily: "monospace", fontSize: 10 }}
                        onClick={() => {
                            const src = `${window.location.origin}/api/dashboards/public/${ctx.selectedDashboard.public_token}`;
                            const code = `<iframe src="${src}" width="100%" height="600" frameborder="0"></iframe>`;
                            navigator.clipboard?.writeText(code);
                        }}
                        title="Нажмите, чтобы скопировать код"
                    >
                        <span className="dsh-public-link-text" style={{ color: "var(--color-text-secondary)" }}>
                            {`<iframe src="${window.location.origin}/api/..." ...>`}
                        </span>
                        <span style={{ flexShrink: 0, fontSize: "var(--text-xs)", color: "var(--color-accent)", fontWeight: 500 }}>Скопировать</span>
                    </div>
                </div>
            )}

            {/* Пользователи */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Пользователи</div>
                    <div className="dsh-settings-section-hint">Индивидуальный доступ к этому дашборду</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {ctx.dashboardAccess.map((access) => {
                        const u = ctx.accessUsersList.find((x) => x.id === access.user_id);
                        const name = u ? (u.full_name || u.email) : access.user_id;
                        const sub = u && u.email !== name ? u.email : null;
                        return (
                            <div key={access.user_id} className="dsh-access-row">
                                <div className="dsh-access-row-info">
                                    <div className="dsh-access-row-name">{name}</div>
                                    {sub && <div className="dsh-access-row-sub">{sub}</div>}
                                </div>
                                <select
                                    className="select"
                                    value={access.role}
                                    onChange={(e) => ctx.updateAccessRole(access.user_id, e.target.value)}
                                >
                                    <option value="viewer">Просмотр</option>
                                    <option value="editor">Редактор</option>
                                </select>
                                <button
                                    type="button"
                                    className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                                    onClick={() => ctx.revokeAccess(access.user_id)}
                                    title="Удалить доступ"
                                >✕</button>
                            </div>
                        );
                    })}
                    {!ctx.dashboardAccess.length && <p className="empty">Нет выданных доступов</p>}
                </div>
                <form onSubmit={ctx.grantAccessSingle} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 6 }}>
                        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 2 }}>
                            <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Пользователь</label>
                            <select
                                className="select"
                                name="user_id"
                                value={ctx.accessAddUserId}
                                onChange={(e) => ctx.setAccessAddUserId(e.target.value)}
                            >
                                <option value="">Выберите…</option>
                                {ctx.accessUsersList
                                    .filter((u) => !ctx.dashboardAccess.some((a) => a.user_id === u.id))
                                    .map((u) => (
                                        <option key={u.id} value={u.id}>
                                            {u.full_name || u.email}
                                            {u.full_name && u.email !== u.full_name ? ` (${u.email})` : ""}
                                        </option>
                                    ))}
                            </select>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Роль</label>
                            <select
                                className="select"
                                name="role"
                                value={ctx.accessAddRole}
                                onChange={(e) => ctx.setAccessAddRole(e.target.value)}
                            >
                                <option value="viewer">Просмотр</option>
                                <option value="editor">Редактор</option>
                            </select>
                        </div>
                    </div>
                    <button type="submit" className="btn-secondary" style={{ alignSelf: "flex-start" }} disabled={!ctx.accessAddUserId}>
                        + Добавить пользователя
                    </button>
                </form>
            </div>

            {/* Теги дашборда */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Теги дашборда</div>
                    <div className="dsh-settings-section-hint">Используются для группового управления доступом</div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {ctx.dashboardTags.map((t) => (
                        <span key={t.id} className="badge" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            {t.tag}
                            <button
                                type="button"
                                style={{ background: "none", border: "none", cursor: "pointer", padding: "0 2px", color: "inherit", lineHeight: 1 }}
                                onClick={() => ctx.revokeDashboardTag(t.id)}
                                title="Удалить тег"
                            >✕</button>
                        </span>
                    ))}
                    {!ctx.dashboardTags.length && <p className="empty" style={{ margin: 0 }}>Нет тегов</p>}
                </div>
                <form onSubmit={ctx.addDashboardTag} style={{ display: "flex", gap: 6 }}>
                    <input className="input" name="tag" placeholder="Название тега…" autoComplete="off" style={{ flex: 1 }} />
                    <button type="submit" className="btn-secondary">+ Добавить</button>
                </form>
            </div>

            {/* Доступ по тегам */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Доступ по тегам</div>
                    <div className="dsh-settings-section-hint">Все пользователи с этим тегом получат доступ</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {ctx.dashboardTagAccess.map((a) => (
                        <div key={a.id} className="dsh-access-row">
                            <div className="dsh-access-row-info">
                                <div className="dsh-access-row-name">{a.tag}</div>
                            </div>
                            <select
                                className="select"
                                value={a.role}
                                onChange={(e) => ctx.updateTagAccessRole(a.tag, e.target.value)}
                            >
                                <option value="viewer">Просмотр</option>
                                <option value="editor">Редактор</option>
                            </select>
                            <button
                                type="button"
                                className="btn-ghost ch-icon-btn ch-icon-btn--danger"
                                onClick={() => ctx.revokeTagAccess(a.id)}
                                title="Удалить"
                            >✕</button>
                        </div>
                    ))}
                    {!ctx.dashboardTagAccess.length && <p className="empty">Нет доступов по тегам</p>}
                </div>
                <form onSubmit={ctx.grantAccessByTag} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 6 }}>
                        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 2 }}>
                            <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Тег</label>
                            <select
                                className="select"
                                value={ctx.accessByTagTag}
                                onChange={(e) => ctx.setAccessByTagTag(e.target.value)}
                            >
                                <option value="">Выберите тег…</option>
                                {ctx.allTagsForAccess.map((t) => (
                                    <option key={t} value={t}>{t}</option>
                                ))}
                            </select>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <label style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", paddingLeft: 2 }}>Роль</label>
                            <select
                                className="select"
                                value={ctx.accessByTagRole}
                                onChange={(e) => ctx.setAccessByTagRole(e.target.value)}
                            >
                                <option value="viewer">Просмотр</option>
                                <option value="editor">Редактор</option>
                            </select>
                        </div>
                    </div>
                    <button type="submit" className="btn-secondary" style={{ alignSelf: "flex-start" }} disabled={!ctx.accessByTagTag.trim()}>
                        + Добавить по тегу
                    </button>
                </form>
            </div>
        </div>
    );
}

/** Вкладка «Отображение»: колонки, тема, заголовок, автообновление. */
function SettingsTabDisplay({ ctx, canEdit }) {
    const s = ctx.dashboardDisplaySettings || {};
    const colsPreset = ctx.selectedDashboard?.layout?.cols_preset || 3;

    const AUTO_REFRESH_OPTIONS = [
        { value: 0, label: "Выключено" },
        { value: 5, label: "5 минут" },
        { value: 15, label: "15 минут" },
        { value: 30, label: "30 минут" },
        { value: 60, label: "1 час" },
    ];

    return (
        <div className="settings-tab-pane">
            {/* Колонки — редактор/admin */}
            {canEdit && (
                <div className="dsh-settings-section">
                    <div>
                        <div className="dsh-settings-section-title">Колонки сетки</div>
                        <div className="dsh-settings-section-hint">Количество чартов в строке по умолчанию</div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                        {[1, 2, 3].map((n) => (
                            <button
                                key={n}
                                type="button"
                                className={colsPreset === n ? "btn-primary" : "btn-secondary"}
                                style={{ flex: 1, justifyContent: "center" }}
                                onClick={() => ctx.saveColsPreset(n)}
                            >
                                {n} {n === 1 ? "колонка" : n < 5 ? "колонки" : "колонок"}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Тема */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Тема</div>
                    <div className="dsh-settings-section-hint">Переопределяет глобальную тему только для этого дашборда</div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                    {[{ v: "auto", l: "Системная" }, { v: "light", l: "Светлая" }, { v: "dark", l: "Тёмная" }].map(({ v, l }) => (
                        <button
                            key={v}
                            type="button"
                            className={(s.theme || "auto") === v ? "btn-primary" : "btn-secondary"}
                            style={{ flex: 1, justifyContent: "center" }}
                            onClick={() => ctx.saveDashboardDisplaySettings({ theme: v })}
                        >{l}</button>
                    ))}
                </div>
            </div>

            {/* Скрыть заголовок */}
            <div className="dsh-settings-section">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div>
                        <div className="dsh-settings-section-title">Скрыть заголовок</div>
                        <div className="dsh-settings-section-hint">Показывать только графики без шапки с кнопками</div>
                    </div>
                    <label className="dsh-toggle">
                        <input
                            type="checkbox"
                            checked={!!s.hideHeader}
                            onChange={(e) => ctx.saveDashboardDisplaySettings({ hideHeader: e.target.checked })}
                        />
                        <span className="dsh-toggle-track" />
                    </label>
                </div>
            </div>

            {/* Автообновление */}
            <div className="dsh-settings-section">
                <div>
                    <div className="dsh-settings-section-title">Автообновление данных</div>
                    <div className="dsh-settings-section-hint">Данные всех графиков будут обновляться автоматически</div>
                </div>
                <select
                    className="select"
                    value={s.autoRefresh || 0}
                    onChange={(e) => ctx.saveDashboardDisplaySettings({ autoRefresh: Number(e.target.value) })}
                >
                    {AUTO_REFRESH_OPTIONS.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                    ))}
                </select>
            </div>
        </div>
    );
}

/** Вкладка «Графики»: список чартов, добавление, фильтры, настройки и превью. */
/** Модальное окно добавления графика на дашборд. */
function AddChartModal({ ctx, onClose }) {
    const [search, setSearch] = useState("");
    const existingChartIds = new Set((ctx.selectedDashboard?.charts || []).map((c) => c.chart_id));
    const available = (ctx.charts || []).filter((c) => {
        if (existingChartIds.has(c.id)) return false;
        if (!search.trim()) return true;
        return c.name.toLowerCase().includes(search.toLowerCase());
    });

    const handleAdd = (chartId) => {
        ctx.addDashboardChart(chartId);
        onClose();
    };

    return createPortal(
        <div className="add-chart-modal-overlay" onClick={onClose}>
            <div className="add-chart-modal" onClick={(e) => e.stopPropagation()}>
                <div className="add-chart-modal-header">
                    <h3>Добавить график</h3>
                    <button
                        type="button"
                        className="dashboard-right-close"
                        onClick={onClose}
                        aria-label="Закрыть"
                    >✕</button>
                </div>
                <div className="add-chart-modal-search">
                    <input
                        className="input"
                        placeholder="Поиск по названию…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        autoFocus
                    />
                </div>
                <div className="add-chart-modal-list">
                    {available.length === 0 ? (
                        <div className="add-chart-modal-empty">
                            {search ? "Ничего не найдено" : "Все доступные графики уже добавлены"}
                        </div>
                    ) : (
                        available.map((c) => (
                            <div key={c.id} className="add-chart-modal-item">
                                <div className="add-chart-modal-item-info">
                                    <div className="add-chart-modal-item-name">{c.name}</div>
                                    <div className="add-chart-modal-item-type">
                                        {CHART_TYPE_LABELS[c.chart_type] || c.chart_type}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="btn-primary"
                                    style={{ padding: "6px 14px", fontSize: "var(--text-xs)" }}
                                    onClick={() => handleAdd(c.id)}
                                >
                                    Добавить
                                </button>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
}


/** Возвращает список полей, реально используемых в графике (для подписей и цветов). */
function getActualSeriesKeys(chart, chartData) {
    if (!chart || !chartData?.rows?.length) return [];
    const mapping = chart.mapping || {};
    const type = chart.chart_type;
    const rows = chartData.rows;

    if (type === "line" || type === "bar" || type === "horizontal_bar") {
        const yKeys = (mapping.y || "").split(",").map((s) => s.trim()).filter(Boolean);
        const multiY = yKeys.length > 1;
        const seriesKey = !multiY ? (mapping.series || "").trim() || null : null;
        const yKey = yKeys.length === 1 ? yKeys[0] : null;

        if (multiY) return yKeys;
        if (seriesKey && rows.some((r) => r[seriesKey] != null)) {
            const uniq = new Set();
            rows.forEach((r) => {
                const v = String(r[seriesKey] ?? "");
                if (v) uniq.add(v);
            });
            return [...uniq].sort();
        }
        if (yKey) return [yKey];
        return [];
    }

    if (type === "pie" || type === "funnel") {
        const labelKeys = (mapping.label || "").split(",").map((s) => s.trim()).filter(Boolean);
        if (labelKeys.length === 0) {
            const single = (mapping.label || "").trim();
            if (single) labelKeys.push(single);
        }
        if (labelKeys.length === 0) return [];
        const getLabel = (row) =>
            labelKeys.length > 1
                ? labelKeys.map((k) => String(row[k] ?? "")).join(" – ")
                : String(row[labelKeys[0]] ?? "");
        const names = new Set();
        rows.forEach((r) => {
            const name = getLabel(r);
            if (name) names.add(name);
        });
        return [...names];
    }

    if (type === "metric") {
        const firstRow = rows[0];
        if (!firstRow) return [];
        const keys = Object.keys(firstRow);
        return keys.length > 0 ? [keys[0]] : [];
    }

    return [];
}

/** Форма настроек графика на дашборде (фильтры, подписи, цвета). */
function DashboardChartInstanceFiltersForm({ ctx, emptyChartMapping }) {
    const edit = ctx.dashboardChartEdit;
    if (!edit) return null;

    const [displayName, setDisplayName] = useState(edit.displayName || "");
    const [instanceFilters, setInstanceFilters] = useState(edit.instanceFilters || { ...emptyChartFilters });
    const [labelOverrides, setLabelOverrides] = useState(edit.instanceFilters?.label_overrides || {});
    const [colorOverrides, setColorOverrides] = useState(edit.instanceFilters?.color_overrides || {});
    const [sortOrder, setSortOrder] = useState(edit.instanceFilters?.sort_order || "asc");

    const chart = edit.chart;
    const datasetColumns = (ctx.datasetColumns ?? []).length > 0 ? ctx.datasetColumns : [];

    const buildInstanceFilters = () => {
        const items = instanceFilters?.items ?? [];
        const filters = items
            .map((item) => {
                const field = item.field?.trim();
                const op = item.op;
                if (!field || !op) return null;
                if (op === "is_null" || op === "not_null") return { field, op };
                if (op === "between") return { field, op, value: [item.value, item.valueTo] };
                if (op === "in" || op === "not_in" || op === "notin") {
                    const values = (item.value || "").split(",").map((v) => v.trim()).filter(Boolean);
                    return { field, op, value: values };
                }
                return { field, op, value: item.value };
            })
            .filter(Boolean);
        const out = filters.length ? { logic: instanceFilters?.logic ?? "and", filters } : { logic: "and", filters: [] };
        const labels = Object.fromEntries(Object.entries(labelOverrides || {}).filter(([, v]) => (v || "").trim() !== ""));
        const colors = Object.fromEntries(Object.entries(colorOverrides || {}).filter(([, v]) => v != null));
        if (Object.keys(labels).length) out.label_overrides = labels;
        if (Object.keys(colors).length) out.color_overrides = colors;
        out.sort_order = sortOrder === "desc" ? "desc" : "asc";
        return out;
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        ctx.updateDashboardChartInstance(edit.chartId, {
            display_name: displayName.trim() || null,
            instance_filters: buildInstanceFilters(),
        });
        ctx.setDashboardChartEdit(null);
    };

    const addFilterItem = () => {
        setInstanceFilters((prev) => ({
            ...prev,
            items: [...(prev?.items ?? []), { ...emptyFilterItem }],
        }));
    };

    const updateFilterItem = (index, field, value) => {
        setInstanceFilters((prev) => ({
            ...prev,
            items: (prev?.items ?? []).map((item, idx) =>
                idx === index ? { ...item, [field]: value } : item
            ),
        }));
    };

    const removeFilterItem = (index) => {
        setInstanceFilters((prev) => ({
            ...prev,
            items: (prev?.items ?? []).filter((_, idx) => idx !== index),
        }));
    };

    return (
        <form className="form-grid form-grid--settings" onSubmit={handleSubmit}>
            <label className="form-field">
                <span className="form-field-label">Отображаемое имя</span>
                <input
                    className="form-field-input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Название на дашборде"
                />
            </label>
            <div className="form-field">
                <span className="form-field-label">Фильтры на дашборде (x &gt; 5, сортировка и т.д.)</span>
                <select
                    className="form-field-input"
                    value={instanceFilters?.logic ?? "and"}
                    onChange={(e) => setInstanceFilters((prev) => ({ ...prev, logic: e.target.value }))}
                >
                    <option value="and">AND</option>
                    <option value="or">OR</option>
                </select>
                <div className="list">
                    {(instanceFilters?.items ?? []).map((item, index) => (
                        <div key={`if-${index}`} className="filter-row">
                            {datasetColumns.length > 0 ? (
                                <select
                                    className="form-field-input"
                                    value={item.field}
                                    onChange={(e) => updateFilterItem(index, "field", e.target.value)}
                                >
                                    <option value="">— Выберите поле —</option>
                                    {datasetColumns.map((col) => (
                                        <option key={col} value={col}>{col}</option>
                                    ))}
                                </select>
                            ) : (
                                <input
                                    className="form-field-input"
                                    placeholder={ctx.chartDatasetColumnsLoading ? "Загрузка…" : "поле"}
                                    value={item.field}
                                    onChange={(e) => updateFilterItem(index, "field", e.target.value)}
                                />
                            )}
                            <select
                                className="form-field-input"
                                value={item.op}
                                onChange={(e) => updateFilterItem(index, "op", e.target.value)}
                            >
                                <option value="eq">=</option>
                                <option value="ne">!=</option>
                                <option value="gt">&gt; (больше)</option>
                                <option value="gte">&gt;= (больше или равно)</option>
                                <option value="lt">&lt; (меньше)</option>
                                <option value="lte">&lt;= (меньше или равно)</option>
                                <option value="between">between (интервал)</option>
                                <option value="in">in</option>
                                <option value="not_in">not in</option>
                                <option value="startswith">начинается с</option>
                                <option value="endswith">заканчивается на</option>
                                <option value="is_null">is null</option>
                                <option value="not_null">not null</option>
                            </select>
                            {item.op !== "is_null" && item.op !== "not_null" && (
                                <input
                                    className="form-field-input"
                                    placeholder={
                                        item.op === "between"
                                            ? "от (YYYY-MM-DD для дат)"
                                            : ["gt", "gte", "lt", "lte"].includes(item.op)
                                                ? "значение (YYYY-MM-DD для дат)"
                                                : "значение"
                                    }
                                    value={item.value}
                                    onChange={(e) => updateFilterItem(index, "value", e.target.value)}
                                />
                            )}
                            {item.op === "between" && (
                                <input
                                    className="form-field-input"
                                    placeholder="до (YYYY-MM-DD)"
                                    value={item.valueTo}
                                    onChange={(e) => updateFilterItem(index, "valueTo", e.target.value)}
                                />
                            )}
                            <button type="button" className="btn btn-ghost" onClick={() => removeFilterItem(index)}>−</button>
                        </div>
                    ))}
                </div>
                <button type="button" className="btn btn-ghost" onClick={addFilterItem}>Добавить условие</button>
            </div>
            {chart && ["line", "bar", "horizontal_bar"].includes(chart.chart_type) && (
                <label className="form-field">
                    <span className="form-field-label">Сортировка по оси X</span>
                    <select
                        className="form-field-input"
                        value={sortOrder}
                        onChange={(e) => setSortOrder(e.target.value)}
                    >
                        <option value="asc">По возрастанию</option>
                        <option value="desc">По убыванию</option>
                    </select>
                </label>
            )}
            {chart && (() => {
                const seriesKeys = getActualSeriesKeys(chart, ctx.chartDataMap[edit.chartId]);
                return seriesKeys.length > 0 ? (
                    <div className="form-field">
                        <span className="form-field-label">Кастомные подписи полей</span>
                        <span className="form-field-hint">Замените отображаемое имя (напр. avg_Рейтинг → Средний рейтинг)</span>
                        <div className="list">
                            {seriesKeys.map((key) => (
                                <div key={key} className="filter-row">
                                    <span className="filter-row-label mono">{key}</span>
                                    <input
                                        className="form-field-input"
                                        placeholder={key}
                                        value={labelOverrides[key] ?? ""}
                                        onChange={(e) => setLabelOverrides((prev) => ({ ...prev, [key]: e.target.value }))}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                ) : null;
            })()}
            {chart && (() => {
                const seriesKeys = getActualSeriesKeys(chart, ctx.chartDataMap[edit.chartId]);
                const CHART_COLORS = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
                return seriesKeys.length > 0 ? (
                    <div className="form-field">
                        <span className="form-field-label">Цвета полей</span>
                        <span className="form-field-hint">Выберите цвет для каждого столбца/серии</span>
                        <div className="list">
                            {seriesKeys.map((key) => (
                                <div key={key} className="filter-row filter-row--color">
                                    <span className="filter-row-label mono">{key}</span>
                                    <div className="color-picker-row">
                                        {CHART_COLORS.map((c) => (
                                            <button
                                                key={c}
                                                type="button"
                                                className={`color-swatch ${(colorOverrides[key] || "") === c ? "color-swatch--active" : ""}`}
                                                style={{ backgroundColor: c }}
                                                onClick={() => setColorOverrides((prev) => ({ ...prev, [key]: prev[key] === c ? undefined : c }))}
                                                title={c}
                                            />
                                        ))}
                                        <input
                                            type="color"
                                            className="color-input-native"
                                            value={colorOverrides[key] || CHART_COLORS[0]}
                                            onChange={(e) => setColorOverrides((prev) => ({ ...prev, [key]: e.target.value }))}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : null;
            })()}
            <div className="actions">
                <button type="submit" className="btn btn-primary">Сохранить</button>
                <button type="button" className="btn btn-ghost" onClick={() => ctx.setDashboardChartEdit(null)}>Отмена</button>
            </div>
        </form>
    );
}

