import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactGridLayout from "react-grid-layout/legacy";
import "./styles.css";

import * as api from "./api/index.js";
import {
  initialState,
  emptyChartForm,
  emptyAggregation,
  emptyKeyValue,
  createDatasetFormState,
  emptyChartMapping,
  emptyFilterItem,
  emptyChartFilters,
  emptyChartConfig,
} from "./constants.js";
import { parseYExpression, metricsToYExpression } from "./chartExpressions.js";
import {
  Snackbar,
  DataTable,
  ChartRenderer,
  KeyValueEditor,
  AccordionSection,
  ChartCardTitle,
  ConfirmDialog,
  SpotlightSearch,
} from "./components/index.js";
import {
  LoginPage,
  FaqPage,
  SourcesPage,
  DatasetsPage,
  AdminPage,
  DashboardsPage,
  ChartsPage,
} from "./pages/index.js";

function PublicChartCard({ chart, data }) {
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
    <div className="dashboard-chart-card">
      <div className="dashboard-chart-card-header">
        <span>{chart.display_name || chart.name}</span>
      </div>
      <div className="dashboard-chart-card-body" ref={bodyRef}>
        <ChartRenderer
          chart={{
            ...chart,
            label_overrides: chart.instance_filters?.label_overrides,
            color_overrides: chart.instance_filters?.color_overrides,
            sort_order: chart.instance_filters?.sort_order,
          }}
          data={data}
          chartHeight={bodyHeight}
        />
      </div>
    </div>
  );
}

function PublicDashboardView({ token }) {
  const [status, setStatus] = useState(initialState);
  const [dashboard, setDashboard] = useState(null);
  const [chartDataMap, setChartDataMap] = useState({});
  const wrapperRef = useRef(null);
  const [gridWidth, setGridWidth] = useState(1200);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setGridWidth(el.offsetWidth || 1200));
    ro.observe(el);
    setGridWidth(el.offsetWidth || 1200);
    return () => ro.disconnect();
  }, [dashboard]);

  useEffect(() => {
    if (!token) return;
    api.apiFetch(`/dashboards/public/${token}`)
      .then(async (data) => {
        setDashboard(data);
        const charts = data.charts || [];
        const results = await Promise.allSettled(
          charts.map((c) =>
            api.apiFetch(`/dashboards/public/${token}/charts/${c.id}/data`).then((d) => [String(c.id), d])
          )
        );
        const map = {};
        results.forEach((r) => {
          if (r.status === "fulfilled") {
            const [id, d] = r.value;
            map[id] = d;
          }
        });
        setChartDataMap(map);
      })
      .catch((error) => setStatus({ type: "error", message: api.formatError(error) }));
  }, [token]);

  const layout = useMemo(() => {
    if (!dashboard?.charts?.length) return [];
    const savedLayout = dashboard.layout?.grid_layout || [];
    const rglVersion = dashboard.layout?.rglVersion || 1;
    const colsPreset = dashboard.layout?.cols_preset || 3;
    const hMult = rglVersion >= 2 ? 1 : 3;
    const layoutMap = {};
    savedLayout.forEach((item) => {
      const h = Math.max(1, Math.round(item.h * hMult));
      // eslint-disable-next-line no-unused-vars
      const { minH: _drop, ...rest } = item;
      layoutMap[item.i] = { ...rest, h, minH: 1 };
    });
    const cols = Math.max(1, Math.min(3, colsPreset));
    const w = 12 / cols;
    return dashboard.charts.map((chart, idx) => {
      const key = String(chart.id);
      if (layoutMap[key]) return layoutMap[key];
      return { i: key, x: (idx % cols) * w, y: Math.floor(idx / cols) * 8, w, h: 8, minH: 1 };
    });
  }, [dashboard]);

  return (
    <div style={{ minHeight: "100vh", background: "var(--color-bg-primary, #f9fafb)" }}>
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "16px 20px",
        background: "var(--card-bg, #fff)",
        borderBottom: "1px solid var(--card-border, #e5e7eb)",
      }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
          {dashboard?.name || "Загрузка…"}
        </h2>
      </div>

      {status.message && (
        <div className={`status ${status.type}`}>{status.message}</div>
      )}

      {dashboard && (
        <div ref={wrapperRef} style={{ padding: "0 0 24px" }}>
          {gridWidth > 0 && (
            <ReactGridLayout
              width={gridWidth}
              layout={layout}
              cols={12}
              rowHeight={40}
              margin={[16, 16]}
              containerPadding={[20, 0]}
              isDraggable={false}
              isResizable={false}
            >
              {dashboard.charts.map((chart) => (
                <div key={String(chart.id)} className="dashboard-chart-grid-item">
                  <PublicChartCard chart={chart} data={chartDataMap[String(chart.id)]} />
                </div>
              ))}
            </ReactGridLayout>
          )}
        </div>
      )}
    </div>
  );
}

function BitrixCallbackView({ params }) {
  const [status, setStatus] = useState(initialState);

  useEffect(() => {
    if (params.error) {
      setStatus({
        type: "error",
        message: params.errorDescription || params.error,
      });
      return;
    }
    if (!params.code) {
      setStatus({ type: "error", message: "Missing Bitrix OAuth code" });
      return;
    }
    setStatus({ type: "", message: "Completing Bitrix login..." });
    let cancelled = false;

    const completeLogin = async () => {
      try {
        const data = await api.apiFetch(
          `/auth/bitrix/callback?code=${encodeURIComponent(params.code)}`
        );
        if (cancelled) return;
        api.setStoredToken(data.access_token);
        window.location.replace("/");
      } catch (error) {
        if (cancelled) return;
        setStatus({ type: "error", message: api.formatError(error) });
      }
    };

    completeLogin();

    return () => {
      cancelled = true;
    };
  }, [params.code, params.error, params.errorDescription]);

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <div className="logo">BI Console</div>
          <div className="subtitle">Bitrix login</div>
        </div>
      </header>

      {status.message && (
        <div className={`status ${status.type}`}>{status.message}</div>
      )}

      <section className="panel">
        <div className="muted">Processing Bitrix authorization...</div>
        <div className="actions">
          <button type="button" onClick={() => window.location.replace("/")}>
            Back to login
          </button>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  const publicToken = api.getPublicToken();
  if (publicToken) {
    return <PublicDashboardView token={publicToken} />;
  }

  const bitrixParams = api.getBitrixCallbackParams();
  if (bitrixParams) {
    return <BitrixCallbackView params={bitrixParams} />;
  }

  const [theme, setTheme] = useState(
    () => localStorage.getItem("bi-theme") || "light"
  );
  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      localStorage.setItem("bi-theme", next);
      if (next === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
      return next;
    });
  };

  const [token, setToken] = useState(api.getStoredToken());
  const [status, setStatus] = useState(initialState);
  const [snackbars, setSnackbars] = useState([]);
  const snackbarIdRef = useRef(0);

  const [spotlightOpen, setSpotlightOpen] = useState(false);

  const [confirmState, setConfirmState] = useState({ open: false, title: "", detail: "", onConfirm: null });
  const showConfirm = (title, detail, onConfirm) =>
    setConfirmState({ open: true, title, detail, onConfirm });
  const hideConfirm = () => setConfirmState((s) => ({ ...s, open: false, onConfirm: null }));
  const handleConfirm = () => { hideConfirm(); confirmState.onConfirm?.(); };
  const showSnackbar = (message, type = "info") => {
    if (!message) return;
    const id = ++snackbarIdRef.current;
    setSnackbars((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setSnackbars((prev) => prev.filter((s) => s.id !== id));
    }, 4000);
  };
  const dismissSnackbar = (id) => {
    setSnackbars((prev) => prev.filter((s) => s.id !== id));
  };
  useEffect(() => {
    if (!status.message || !status.type) return;
    const id = ++snackbarIdRef.current;
    const message = status.message;
    const type = status.type;
    setSnackbars((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setSnackbars((prev) => prev.filter((s) => s.id !== id)), 4000);
    setStatus(initialState);
  }, [status.message, status.type]);

  // JWT expiry warning — показываем toast за 5 минут до истечения
  useEffect(() => {
    if (!token) return;
    const exp = api.getTokenExp(token);
    if (!exp) return;
    const warnAt = exp - 5 * 60 * 1000; // за 5 минут
    const now = Date.now();
    if (warnAt <= now) return; // уже прошло
    const timerId = setTimeout(() => {
      const remaining = Math.round((exp - Date.now()) / 1000 / 60);
      const id = ++snackbarIdRef.current;
      setSnackbars((prev) => [
        ...prev,
        {
          id,
          message: `Сессия истекает через ~${remaining} мин. Сохраните работу и войдите снова.`,
          type: "warning",
          persistent: true,
        },
      ]);
    }, warnAt - now);
    return () => clearTimeout(timerId);
  }, [token]);

  const [currentUser, setCurrentUser] = useState(null);
  const [view, setView] = useState("dashboards");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("sidebarCollapsed") === "true"
  );

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((v) => {
      const next = !v;
      localStorage.setItem("sidebarCollapsed", String(next));
      return next;
    });
  };

  const [dashboards, setDashboards] = useState([]);
  const [dashboardsLoading, setDashboardsLoading] = useState(false);
  const [dashboardsError, setDashboardsError] = useState(null);
  const [sources, setSources] = useState([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState(null);
  const [datasets, setDatasets] = useState([]);
  const [datasetsLoading, setDatasetsLoading] = useState(false);
  const [datasetsError, setDatasetsError] = useState(null);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState(null);
  const [chartsLoading, setChartsLoading] = useState(false);
  const [chartsError, setChartsError] = useState(null);
  const [dashboardAccess, setDashboardAccess] = useState([]);
  const [dashboardTags, setDashboardTags] = useState([]);
  const [dashboardTagAccess, setDashboardTagAccess] = useState([]);
  const [accessUsersList, setAccessUsersList] = useState([]);
  const [allTagsForAccess, setAllTagsForAccess] = useState([]);
  const [accessSelectedUserIds, setAccessSelectedUserIds] = useState([]);
  const [accessUserSearch, setAccessUserSearch] = useState("");
  const [accessMultiselectOpen, setAccessMultiselectOpen] = useState(false);
  const accessMultiselectRef = useRef(null);
  const [showCreateDashboardModal, setShowCreateDashboardModal] = useState(false);
  const [dashboardRightOpen, setDashboardRightOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("general");
  const [accordionOpen, setAccordionOpen] = useState({ generalSettings: true, generalFilters: false, generalTags: false, accessPublic: true, accessByTag: false, accessUsers: true, chartsList: true, chartSettings: true, chartPreview: false });
  const toggleAccordion = (id) => setAccordionOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleChartAccordion = (id) => setAccordionOpen((prev) => {
    const next = { ...prev, [id]: !prev[id] };
    if (id === "chartSettings" && next.chartSettings) next.chartPreview = false;
    if (id === "chartPreview" && next.chartPreview) next.chartSettings = false;
    return next;
  });
  const [chartSectionOpen, setChartSectionOpen] = useState({ aggregation: false, chartFilters: false });
  const toggleChartSection = (id) => setChartSectionOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  const [chartDatasetColumns, setChartDatasetColumns] = useState([]);
  const [chartDatasetColumnsLoading, setChartDatasetColumnsLoading] = useState(false);
  const [chartDatasetColumnsError, setChartDatasetColumnsError] = useState(false);
  const [tableColumnsDropdownOpen, setTableColumnsDropdownOpen] = useState(false);
  const [tableColumnsSearch, setTableColumnsSearch] = useState("");
  const tableColumnsDropdownRef = useRef(null);
  const [yFieldsDropdownOpen, setYFieldsDropdownOpen] = useState(false);
  const [yFieldsSearch, setYFieldsSearch] = useState("");
  const yFieldsDropdownRef = useRef(null);
  const [pieLabelDropdownOpen, setPieLabelDropdownOpen] = useState(false);
  const [pieLabelSearch, setPieLabelSearch] = useState("");
  const pieLabelDropdownRef = useRef(null);
  const [dashboardTagFilter, setDashboardTagFilter] = useState("");
  const [accessAddUserId, setAccessAddUserId] = useState("");
  const [accessAddRole, setAccessAddRole] = useState("viewer");
  const [accessByTagTag, setAccessByTagTag] = useState("");
  const [accessByTagRole, setAccessByTagRole] = useState("viewer");
  const [sourceTables, setSourceTables] = useState([]);
  const [sourcesTab, setSourcesTab] = useState("list"); // "list" | "create"
  const [sourcesTypeFilter, setSourcesTypeFilter] = useState(""); // "" | "postgres" | "api" | "excel"
  const [chartsTab, setChartsTab] = useState("list"); // "list" | "create"
  const [charts, setCharts] = useState([]);
  const [selectedChartForPreview, setSelectedChartForPreview] = useState(null);
  const [datasetsTab, setDatasetsTab] = useState("list"); // "list" | "create"
  const [datasetsSourceFilter, setDatasetsSourceFilter] = useState(""); // "" | "postgres" | "api" | "excel"
  const [excelSheets, setExcelSheets] = useState([]); // list of sheet names for selected Excel source
  const [datasetPreviewPopupOpen, setDatasetPreviewPopupOpen] = useState(false);
  const [datasetPreviewData, setDatasetPreviewData] = useState(null);
  const [datasetPreviewMode, setDatasetPreviewMode] = useState(null); // "ad-hoc" | "dataset" | null
  const [lastPreviewAdHocParams, setLastPreviewAdHocParams] = useState(null); // { sourceId, definition } для "Загрузить ещё"
  const [adminTab, setAdminTab] = useState("list"); // "list" | "create" | "activity"
  const [activityUserId, setActivityUserId] = useState(null);
  const [userActivityLogs, setUserActivityLogs] = useState([]);
  const [adminUserForm, setAdminUserForm] = useState({
    mode: "create",
    id: "",
    email: "",
    password: "",
    full_name: "",
    bitrix_user_id: "",
    user_type: "client",
    is_admin: false,
    is_active: true,
    tags: "",
  });
  const [adminTagFilter, setAdminTagFilter] = useState("");
  const [adminRoleFilter, setAdminRoleFilter] = useState(""); // "" | "client" | "employee"
  const [adminActiveFilter, setAdminActiveFilter] = useState(""); // "" | "active" | "inactive"

  const DB_SOURCE_TYPES = ["postgres", "mysql", "mssql", "clickhouse"];
  const DB_DEFAULT_PORTS = { postgres: "5432", mysql: "3306", mssql: "1433", clickhouse: "8123" };
  const [sourceForm, setSourceForm] = useState({
    mode: "create",
    id: "",
    type: "postgres",
    name: "",
    host: "",
    port: "5432",
    database: "",
    user: "",
    password: "",
    baseUrl: "",
    apiToken: "",
    tags: [],
  });
  const [datasetForm, setDatasetForm] = useState(createDatasetFormState());

  const [selectedDashboardId, setSelectedDashboardId] = useState("");
  const [selectedChartData, setSelectedChartData] = useState(null);
  const [dashboardCreateForm, setDashboardCreateForm] = useState({
    name: "",
    description: "",
    isPublic: false,
  });
  const [dashboardForm, setDashboardForm] = useState({ name: "", layoutPreset: "auto" });
  const [dashboardDisplaySettings, setDashboardDisplaySettings] = useState({ theme: "auto", hideHeader: false, autoRefresh: 0 });
  const [chartForm, setChartForm] = useState(emptyChartForm);
  const [aggregation, setAggregation] = useState(emptyAggregation);
  const [chartMapping, setChartMapping] = useState({ ...emptyChartMapping });
  const [chartConfig, setChartConfig] = useState({ ...emptyChartConfig });
  const [chartFilters, setChartFilters] = useState({ ...emptyChartFilters });
  const [dashboardFilters, setDashboardFilters] = useState({ ...emptyChartFilters });
  const [dashboardChartEdit, setDashboardChartEdit] = useState(null); // { chartId, displayName, instanceFilters }
  const [selectedChart, setSelectedChart] = useState(null);
  const [chartDataMap, setChartDataMap] = useState({});
  const [chartPreferences, setChartPreferences] = useState({}); // { [chartId]: { display_name?, span? } }
  const [dashboardMySettings, setDashboardMySettings] = useState({ personal_name: null, personal_description: null });
  const [dashboardViewMode, setDashboardViewMode] = useState("edit");
  const [chartDatasetPreviewOpen, setChartDatasetPreviewOpen] = useState(false);
  const [chartDatasetPreviewDatasetId, setChartDatasetPreviewDatasetId] = useState(null);
  const [chartDatasetPreviewCache, setChartDatasetPreviewCache] = useState({}); // { [datasetId]: data }
  const [chartPreviewModalOpen, setChartPreviewModalOpen] = useState(false);
  const [chartFormPreviewData, setChartFormPreviewData] = useState(null);

  const selectedDashboard = useMemo(
    () => dashboards.find((item) => item.id === selectedDashboardId) || null,
    [dashboards, selectedDashboardId]
  );
  const dashboardTagsList = useMemo(() => {
    const set = new Set();
    dashboards.forEach((d) => (d.tags || []).forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [dashboards]);
  const filteredDashboards = useMemo(() => {
    if (!dashboardTagFilter) return dashboards;
    return dashboards.filter((d) => (d.tags || []).includes(dashboardTagFilter));
  }, [dashboards, dashboardTagFilter]);
  const filteredSources = useMemo(() => {
    if (!sourcesTypeFilter) return sources;
    return sources.filter((s) => (s.source_type || "") === sourcesTypeFilter);
  }, [sources, sourcesTypeFilter]);
  const filteredDatasets = useMemo(() => {
    if (!datasetsSourceFilter) return datasets;
    return datasets.filter((d) => {
      const src = sources.find((s) => s.id === d.source_id);
      return src && src.source_type === datasetsSourceFilter;
    });
  }, [datasets, sources, datasetsSourceFilter]);
  const orderedCharts = useMemo(() => {
    if (!selectedDashboard?.charts?.length) return [];
    const order = selectedDashboard.layout?.chart_order;
    const charts = selectedDashboard.charts;
    const byId = (c, id) => String(c.id) === String(id);
    if (Array.isArray(order) && order.length > 0) {
      const ordered = order.map((id) => charts.find((c) => byId(c, id))).filter(Boolean);
      const orderedIds = new Set(order.map(String));
      const unordered = charts.filter((c) => !orderedIds.has(String(c.id)));
      const result = [...ordered, ...unordered];
      if (result.length > 0) return result;
    }
    return charts;
  }, [selectedDashboard?.id, selectedDashboard?.charts, selectedDashboard?.layout?.chart_order]);
  const selectedChartDataset = useMemo(
    () => datasets.find((item) => item.id === chartForm.datasetId) || null,
    [datasets, chartForm.datasetId]
  );
  const selectedSource = useMemo(
    () => sources.find((item) => item.id === datasetForm.sourceId) || null,
    [sources, datasetForm.sourceId]
  );
  const datasetTypeLocked = Boolean(selectedSource) || datasetForm.mode === "edit";

  const adminTagsList = useMemo(() => {
    const set = new Set();
    users.forEach((u) => (u.tags || []).forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [users]);
  const filteredAdminUsers = useMemo(() => {
    return users.filter((user) => {
      if (adminTagFilter && !(user.tags || []).includes(adminTagFilter)) return false;
      if (adminRoleFilter && user.user_type !== adminRoleFilter) return false;
      if (adminActiveFilter === "active" && !user.is_active) return false;
      if (adminActiveFilter === "inactive" && user.is_active) return false;
      return true;
    });
  }, [users, adminTagFilter, adminRoleFilter, adminActiveFilter]);

  useEffect(() => {
    if (selectedDashboard) {
      const preset =
        selectedDashboard.layout && selectedDashboard.layout.preset
          ? selectedDashboard.layout.preset
          : "auto";
      setDashboardForm({
        name: selectedDashboard.name || "",
        description: selectedDashboard.description || "",
        layoutPreset: preset,
      });
      try {
        const stored = localStorage.getItem(`bi_display_${selectedDashboard.id}`);
        setDashboardDisplaySettings(stored ? JSON.parse(stored) : { theme: "auto", hideHeader: false, autoRefresh: 0 });
      } catch {
        setDashboardDisplaySettings({ theme: "auto", hideHeader: false, autoRefresh: 0 });
      }
    } else {
      setDashboardForm({ name: "", layoutPreset: "auto" });
      setDashboardDisplaySettings({ theme: "auto", hideHeader: false, autoRefresh: 0 });
      setChartPreferences({});
    }
    setChartForm(emptyChartForm);
    setAggregation(emptyAggregation);
    setChartMapping({ ...emptyChartMapping });
    setChartFilters({ ...emptyChartFilters });
    setDashboardFilters({ ...emptyChartFilters });
    setSelectedChart(null);
    setDashboardChartEdit(null);
  }, [selectedDashboardId, selectedDashboard]);

  useEffect(() => {
    if (!token || !selectedDashboardId) {
      setChartPreferences({});
      setDashboardMySettings({ personal_name: null, personal_description: null });
      return;
    }
    api.apiFetch(`/dashboards/${selectedDashboardId}/chart-preferences`, { token })
      .then((list) => {
        const map = {};
        (list || []).forEach((p) => {
          map[String(p.chart_id)] = { display_name: p.display_name ?? null, span: p.span ?? null, height: p.height ?? null };
        });
        setChartPreferences(map);
      })
      .catch(() => setChartPreferences({}));
    api.getDashboardMySettings(selectedDashboardId, token)
      .then((s) => setDashboardMySettings(s || { personal_name: null, personal_description: null }))
      .catch(() => setDashboardMySettings({ personal_name: null, personal_description: null }));
  }, [token, selectedDashboardId]);

  useEffect(() => {
    if (!selectedSource) {
      return;
    }
    const map = { postgres: "sql", api: "api", excel: "excel" };
    const expectedType = map[selectedSource.source_type];
    if (!expectedType || datasetForm.datasetType === expectedType) {
      return;
    }
    setDatasetForm((prev) => ({ ...prev, datasetType: expectedType }));
  }, [selectedSource, datasetForm.datasetType]);

  const openChartDatasetPreview = async (datasetId) => {
    if (!datasetId || !token) return;
    const id = String(datasetId).trim();
    if (!id) return;
    if (chartDatasetPreviewCache[id]) {
      setChartDatasetPreviewDatasetId(id);
      setChartDatasetPreviewOpen(true);
      return;
    }
    try {
      const data = await api.apiFetch(`/datasets/${id}/preview`, {
        token,
        method: "POST",
      });
      setChartDatasetPreviewCache((prev) => ({ ...prev, [id]: data }));
      setChartDatasetPreviewDatasetId(id);
      setChartDatasetPreviewOpen(true);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const closeChartDatasetPreview = () => {
    setChartDatasetPreviewOpen(false);
    setChartDatasetPreviewDatasetId(null);
  };

  const loadChartColumns = (datasetId) => {
    if (!datasetId || !token) {
      setChartDatasetColumns([]);
      setChartDatasetColumnsLoading(false);
      setChartDatasetColumnsError(false);
      return;
    }
    const id = String(datasetId).trim();
    if (!id) return;
    setChartDatasetColumns([]);
    setChartDatasetColumnsLoading(true);
    setChartDatasetColumnsError(false);
    api.apiFetch(`/datasets/${id}/preview`, {
      token,
      method: "POST",
      body: { max_rows: 1 },
    })
      .then((data) => {
        const cols = Array.isArray(data.columns) ? data.columns : [];
        if (cols.length > 0) {
          setChartDatasetColumns(cols);
          setChartDatasetColumnsLoading(false);
          setChartDatasetColumnsError(false);
          return;
        }
        return api.apiFetch(`/datasets/${id}/cache`, { token }).then((cacheData) => {
          const cacheCols = Array.isArray(cacheData.columns) ? cacheData.columns : [];
          setChartDatasetColumns(cacheCols);
          setChartDatasetColumnsLoading(false);
          setChartDatasetColumnsError(cacheCols.length === 0);
        });
      })
      .catch(() => {
        setChartDatasetColumnsLoading(false);
        setChartDatasetColumnsError(true);
        api.apiFetch(`/datasets/${id}/cache`, { token })
          .then((cacheData) => {
            if (Array.isArray(cacheData.columns) && cacheData.columns.length > 0) {
              setChartDatasetColumns(cacheData.columns);
              setChartDatasetColumnsError(false);
            }
          })
          .catch(() => {});
      });
  };

  const isAdmin = Boolean(currentUser?.is_admin);

  // Глобальные горячие клавиши
  useEffect(() => {
    const handler = (e) => {
      // Ctrl+K — Spotlight
      if (e.ctrlKey && e.key === "k") {
        e.preventDefault();
        if (token) setSpotlightOpen((v) => !v);
        return;
      }
      // Escape — закрыть модалки
      if (e.key === "Escape") {
        setSpotlightOpen(false);
        setConfirmState((s) => s.open ? { ...s, open: false, onConfirm: null } : s);
        return;
      }
      // Ctrl+S — сабмит активной формы
      if (e.ctrlKey && e.key === "s") {
        e.preventDefault();
        const form = document.querySelector("form");
        if (form) form.requestSubmit();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [token]);

  useEffect(() => {
    if (!token) {
      setCurrentUser(null);
      return;
    }
    api.apiFetch("/auth/users/me", { token })
      .then((user) => setCurrentUser(user))
      .catch(() => {
        api.setStoredToken("");
        setToken("");
      });
  }, [token]);

  useEffect(() => {
    if (!token || view !== "charts") {
      return;
    }
    loadCharts();
    loadDatasets();
  }, [token, view]);

  useEffect(() => {
    if (view !== "charts" || chartsTab !== "create" || !chartForm.datasetId?.trim()) {
      setChartFormPreviewData(null);
      return;
    }
    const t = setTimeout(loadChartPreviewAdHoc, 400);
    return () => clearTimeout(t);
  // Только dataset и aggregation влияют на то, что возвращает бэкенд.
  // chartMapping, chartConfig (computed fields, filters, sorting) — client-side, бэкенд их не использует.
  }, [view, chartsTab, chartForm.datasetId, aggregation]);

  useEffect(() => {
    if (!token || view !== "datasets") {
      return;
    }
    loadSources();
    loadDatasets();
  }, [token, view]);

  useEffect(() => {
    if (view === "datasets" && datasetForm.sourceId) {
      loadSourceTables(datasetForm.sourceId);
    } else {
      setSourceTables([]);
    }
  }, [view, datasetForm.sourceId]);

  useEffect(() => {
    if (
      view === "datasets" &&
      datasetForm.sourceId &&
      selectedSource?.source_type === "excel" &&
      token
    ) {
      api.apiFetch(`/data-sources/${datasetForm.sourceId}/excel/sheets`, { token })
        .then((names) => setExcelSheets(Array.isArray(names) ? names : []))
        .catch(() => setExcelSheets([]));
    } else {
      setExcelSheets([]);
    }
  }, [view, datasetForm.sourceId, selectedSource?.source_type, token]);

  useEffect(() => {
    if (!token || view !== "sources") {
      return;
    }
    loadSources();
  }, [token, view]);

  useEffect(() => {
    if (!token || view !== "admin") {
      return;
    }
    loadUsers();
  }, [token, view]);

  useEffect(() => {
    if (!token || view !== "dashboards") {
      return;
    }
    loadDatasets();
    if (isAdmin) loadCharts();
  }, [token, view, isAdmin]);

  useEffect(() => {
    if (!isAdmin || !selectedDashboardId) {
      setDashboardAccess([]);
      setDashboardTagAccess([]);
      setAccessUsersList([]);
      setAllTagsForAccess([]);
      return;
    }
    loadDashboardAccess(selectedDashboardId);
    loadDashboardTags(selectedDashboardId);
    loadDashboardTagAccess(selectedDashboardId);
    (async () => {
      try {
        const [userList, tagsList] = await Promise.all([
          api.apiFetch("/admin/users/", { token }),
          api.apiFetch("/admin/users/tags", { token }).catch(() => []),
        ]);
        setAccessUsersList(userList || []);
        setAllTagsForAccess(tagsList || []);
      } catch {
        setAccessUsersList([]);
        setAllTagsForAccess([]);
      }
    })();
  }, [isAdmin, selectedDashboardId]);

  useEffect(() => {
    if (currentUser?.user_type === "client" && !currentUser?.is_admin && (view === "sources" || view === "datasets")) {
      setView("faq");
    }
  }, [currentUser?.user_type, currentUser?.is_admin, view]);

  useEffect(() => {
    if (token && view === "dashboards") {
      loadDashboards();
    }
  }, [token, view]);

  useEffect(() => {
    if (!accessMultiselectOpen) return;
    const onDocClick = (e) => {
      if (accessMultiselectRef.current && !accessMultiselectRef.current.contains(e.target)) {
        setAccessMultiselectOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [accessMultiselectOpen]);

  useEffect(() => {
    if (!tableColumnsDropdownOpen) return;
    const onDocClick = (e) => {
      if (tableColumnsDropdownRef.current && !tableColumnsDropdownRef.current.contains(e.target)) {
        setTableColumnsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [tableColumnsDropdownOpen]);

  useEffect(() => {
    if (!yFieldsDropdownOpen) return;
    const onDocClick = (e) => {
      if (yFieldsDropdownRef.current && !yFieldsDropdownRef.current.contains(e.target)) {
        setYFieldsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [yFieldsDropdownOpen]);

  useEffect(() => {
    if (!pieLabelDropdownOpen) return;
    const onDocClick = (e) => {
      if (pieLabelDropdownRef.current && !pieLabelDropdownRef.current.contains(e.target)) {
        setPieLabelDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [pieLabelDropdownOpen]);

  useEffect(() => {
    if (token && view === "dashboards" && selectedDashboardId && selectedDashboard?.charts?.length) {
      loadAllChartsData();
    }
  }, [token, view, selectedDashboardId, selectedDashboard?.id, selectedDashboard?.charts?.length]);

  const handleLogin = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    const form = event.target;
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) {
      setStatus({ type: "error", message: "Email and password required" });
      return;
    }
    const payload = new URLSearchParams();
    payload.set("username", email);
    payload.set("password", password);
    try {
      const response = await fetch(`${api.API_BASE}/auth/jwt/login`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: payload,
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || response.statusText);
      }
      const data = await response.json();
      api.setStoredToken(data.access_token);
      setToken(data.access_token);
      form.reset();
      setStatus({ type: "success", message: "Logged in" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const handleBitrixLogin = () => {
    window.location.href = `${api.API_BASE}/auth/bitrix/login`;
  };

  const handleLogout = () => {
    api.setStoredToken("");
    setToken("");
    setDashboards([]);
    setSources([]);
    setDatasets([]);
    setUsers([]);
    setDashboardAccess([]);
    setSelectedDashboardId("");
    setSelectedChartData(null);
    setSelectedChart(null);
  };

  const loadDashboards = async () => {
    setStatus(initialState);
    setDashboardsLoading(true);
    setDashboardsError(null);
    try {
      const data = await api.apiFetch("/dashboards/", { token });
      setDashboards(data);
    } catch (error) {
      setDashboardsError(api.formatError(error));
      setStatus({ type: "error", message: api.formatError(error) });
    } finally {
      setDashboardsLoading(false);
    }
  };

  const loadSources = async () => {
    setStatus(initialState);
    setSourcesLoading(true);
    setSourcesError(null);
    try {
      const data = await api.apiFetch("/data-sources/", { token });
      setSources(data);
      setSourceTables([]);
    } catch (error) {
      setSourcesError(api.formatError(error));
      setStatus({ type: "error", message: api.formatError(error) });
    } finally {
      setSourcesLoading(false);
    }
  };

  const loadDatasets = async () => {
    setStatus(initialState);
    setDatasetsLoading(true);
    setDatasetsError(null);
    try {
      const data = await api.apiFetch("/datasets/", { token });
      setDatasets(data);
    } catch (error) {
      setDatasetsError(api.formatError(error));
      setStatus({ type: "error", message: api.formatError(error) });
    } finally {
      setDatasetsLoading(false);
    }
  };

  const loadCharts = async () => {
    setStatus(initialState);
    setChartsLoading(true);
    setChartsError(null);
    try {
      const data = await api.apiFetch("/charts/", { token });
      setCharts(data);
    } catch (error) {
      setChartsError(api.formatError(error));
      setStatus({ type: "error", message: api.formatError(error) });
    } finally {
      setChartsLoading(false);
    }
  };

  const loadChartPreviewData = async (chartId) => {
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/charts/${chartId}/preview`, { token });
      setSelectedChartData(data);
      setChartPreviewModalOpen(true);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const loadChartPreviewAdHoc = async () => {
    if (!chartForm.datasetId?.trim() || !token) {
      setChartFormPreviewData(null);
      return;
    }
    try {
      const effectiveChartType =
        chartForm.chartType === "bar" && chartForm.barOrientation === "horizontal"
          ? "horizontal_bar"
          : chartForm.chartType;
      const payload = {
        dataset_id: chartForm.datasetId.trim(),
        chart_type: effectiveChartType,
        mapping: buildChartMapping(),
        options: buildChartOptions(),
        config: chartConfig,
      };
      const data = await api.apiFetch("/charts/preview-ad-hoc", {
        token,
        method: "POST",
        body: payload,
      });
      setChartFormPreviewData(data);
    } catch {
      setChartFormPreviewData(null);
    }
  };

  const loadUsers = async () => {
    setStatus(initialState);
    setUsersLoading(true);
    setUsersError(null);
    try {
      const data = await api.apiFetch("/admin/users/", { token });
      setUsers(data);
    } catch (error) {
      setUsersError(api.formatError(error));
      setStatus({ type: "error", message: api.formatError(error) });
    } finally {
      setUsersLoading(false);
    }
  };

  const loadUserActivity = async (userId) => {
    if (!userId) return;
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/audit/?user_id=${userId}&limit=200`, { token });
      setUserActivityLogs(data);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
      setUserActivityLogs([]);
    }
  };

  useEffect(() => {
    if (token && view === "admin" && adminTab === "activity" && activityUserId) {
      loadUserActivity(activityUserId);
    }
  }, [token, view, adminTab, activityUserId]);

  const loadDashboardAccess = async (dashboardId) => {
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/dashboards/${dashboardId}/access`, { token });
      setDashboardAccess(data);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const loadDashboardTags = async (dashboardId) => {
    try {
      const data = await api.apiFetch(`/dashboards/${dashboardId}/tags`, { token });
      setDashboardTags(data);
    } catch {
      setDashboardTags([]);
    }
  };

  const loadDashboardTagAccess = async (dashboardId) => {
    try {
      const data = await api.apiFetch(`/dashboards/${dashboardId}/access/tags`, { token });
      setDashboardTagAccess(data);
    } catch {
      setDashboardTagAccess([]);
    }
  };

  const loadAccessUsersList = async () => {
    try {
      const userList = await api.apiFetch("/admin/users/", { token });
      setAccessUsersList(userList || []);
    } catch {
      setAccessUsersList([]);
    }
  };

  const loadAllTagsForAccess = async () => {
    try {
      const tagsList = await api.apiFetch("/admin/users/tags", { token });
      setAllTagsForAccess(tagsList || []);
    } catch {
      setAllTagsForAccess([]);
    }
  };

  const createDashboard = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    try {
      const name = dashboardCreateForm.name.trim();
      if (!name) {
        setStatus({ type: "error", message: "Name is required" });
        return;
      }
      const payload = {
        name,
        is_public: dashboardCreateForm.isPublic,
        description: dashboardCreateForm.description.trim() || null,
      };
      const created = await api.apiFetch("/dashboards/", {
        token,
        method: "POST",
        body: payload,
      });
      setDashboards((prev) => [created, ...prev]);
      setDashboardCreateForm({ name: "", description: "", isPublic: false });
      setShowCreateDashboardModal(false);
      setStatus({ type: "success", message: "Дашборд создан" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const togglePublicDashboard = async (dashboardId, makePublic) => {
    setStatus(initialState);
    try {
      const updated = await api.apiFetch(`/dashboards/${dashboardId}`, {
        token,
        method: "PATCH",
        body: { is_public: makePublic },
      });
      setDashboards((prev) =>
        prev.map((item) => (item.id === dashboardId ? updated : item))
      );
      setStatus({ type: "success", message: "Dashboard updated" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const updateDashboard = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId) {
      setStatus({ type: "error", message: "Select a dashboard" });
      return;
    }
    setStatus(initialState);
    try {
      const name = dashboardForm.name.trim();
      if (!name) {
        setStatus({ type: "error", message: "Name is required" });
        return;
      }
      const payload = {
        name,
        layout: selectedDashboard?.layout || {},
        description: dashboardForm.description?.trim() || null,
      };
      const updated = await api.apiFetch(`/dashboards/${selectedDashboardId}`, {
        token,
        method: "PATCH",
        body: payload,
      });
      setDashboards((prev) =>
        prev.map((item) => (item.id === selectedDashboardId ? updated : item))
      );
      setStatus({ type: "success", message: "Дашборд обновлён" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const updateAccessRole = async (userId, role) => {
    if (!selectedDashboardId) return;
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access`, {
        token,
        method: "POST",
        body: { user_id: userId, role },
      });
      await loadDashboardAccess(selectedDashboardId);
      setStatus({ type: "success", message: "Роль обновлена" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const grantAccessSingle = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId || !accessAddUserId) {
      setStatus({ type: "error", message: "Выберите пользователя" });
      return;
    }
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access`, {
        token,
        method: "POST",
        body: { user_id: accessAddUserId, role: accessAddRole },
      });
      await loadDashboardAccess(selectedDashboardId);
      setAccessAddUserId("");
      setStatus({ type: "success", message: "Доступ выдан" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const grantAccessByTag = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId || !accessByTagTag.trim()) {
      setStatus({ type: "error", message: "Выберите тег" });
      return;
    }
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access/by-tag`, {
        token,
        method: "POST",
        body: { tag: accessByTagTag.trim().toLowerCase(), role: accessByTagRole },
      });
      await Promise.all([loadDashboardAccess(selectedDashboardId), loadDashboardTagAccess(selectedDashboardId)]);
      setAccessByTagTag("");
      setStatus({ type: "success", message: "Доступ по тегу выдан" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const copyPublicLink = () => {
    if (!publicLink) return;
    navigator.clipboard.writeText(publicLink).then(() => setStatus({ type: "success", message: "Ссылка скопирована" }));
  };

  const setChartSpan = async (chartId, span) => {
    if (!selectedDashboardId) return;
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/charts/${chartId}/preference`, {
        token,
        method: "PATCH",
        body: { span },
      });
      setChartPreferences((prev) => ({
        ...prev,
        [String(chartId)]: { ...prev[String(chartId)], span },
      }));
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const setChartHeight = async (chartId, height) => {
    if (!selectedDashboardId) return;
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/charts/${chartId}/preference`, {
        token,
        method: "PATCH",
        body: { height },
      });
      setChartPreferences((prev) => ({
        ...prev,
        [String(chartId)]: { ...prev[String(chartId)], height },
      }));
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const setChartDisplayName = async (chartId, displayName) => {
    if (!selectedDashboardId) return;
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/charts/${chartId}/preference`, {
        token,
        method: "PATCH",
        body: { display_name: displayName || null },
      });
      setChartPreferences((prev) => ({
        ...prev,
        [String(chartId)]: { ...prev[String(chartId)], display_name: displayName || null },
      }));
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const reorderCharts = useCallback(async (newChartOrder) => {
    if (!selectedDashboardId || !selectedDashboard) return;
    const layout = { ...(selectedDashboard.layout || {}), chart_order: newChartOrder };
    // Optimistic update — apply immediately so UI doesn't flicker while waiting for API
    setDashboards((prev) =>
      prev.map((item) =>
        String(item.id) === String(selectedDashboardId)
          ? { ...item, layout }
          : item
      )
    );
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}`, {
        token,
        method: "PATCH",
        body: { layout },
      });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
      // Revert on failure
      setDashboards((prev) =>
        prev.map((item) =>
          String(item.id) === String(selectedDashboardId)
            ? { ...item, layout: selectedDashboard.layout }
            : item
        )
      );
    }
  }, [selectedDashboardId, selectedDashboard, token]);

  const saveGridLayout = useCallback(async (gridLayout) => {
    if (!selectedDashboardId || !selectedDashboard) return;
    const layout = { ...(selectedDashboard.layout || {}), grid_layout: gridLayout, rowHeight: 40, rglVersion: 2 };
    setDashboards((prev) =>
      prev.map((item) =>
        String(item.id) === String(selectedDashboardId)
          ? { ...item, layout }
          : item
      )
    );
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}`, {
        token,
        method: "PATCH",
        body: { layout },
      });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
      setDashboards((prev) =>
        prev.map((item) =>
          String(item.id) === String(selectedDashboardId)
            ? { ...item, layout: selectedDashboard.layout }
            : item
        )
      );
    }
  }, [selectedDashboardId, selectedDashboard, token]);

  const saveDashboardDisplaySettings = useCallback((patch) => {
    if (!selectedDashboardId) return;
    setDashboardDisplaySettings((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(`bi_display_${selectedDashboardId}`, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [selectedDashboardId]);

  const saveColsPreset = useCallback(async (cols) => {
    if (!selectedDashboardId || !selectedDashboard) return;
    const layout = { ...(selectedDashboard.layout || {}), cols_preset: cols };
    setDashboards((prev) =>
      prev.map((item) => String(item.id) === String(selectedDashboardId) ? { ...item, layout } : item)
    );
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}`, { token, method: "PATCH", body: { layout } });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  }, [selectedDashboardId, selectedDashboard, token]);

  // Auto-refresh interval
  useEffect(() => {
    const mins = dashboardDisplaySettings.autoRefresh;
    if (!mins || !selectedDashboardId || !selectedDashboard?.charts?.length) return;
    const id = setInterval(() => loadAllChartsData(), mins * 60 * 1000);
    return () => clearInterval(id);
  }, [dashboardDisplaySettings.autoRefresh, selectedDashboardId, selectedDashboard?.charts?.length]);

  const saveDashboardMySettings = useCallback(async (payload) => {
    if (!selectedDashboardId) return;
    try {
      const updated = await api.patchDashboardMySettings(selectedDashboardId, payload, token);
      setDashboardMySettings(updated || { personal_name: null, personal_description: null });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  }, [selectedDashboardId, token]);

  const moveChartUp = useCallback(async (chartId) => {
    if (!selectedDashboardId || !selectedDashboard) return;
    const charts = selectedDashboard.charts || [];
    if (charts.length === 0) return;
    const order = selectedDashboard.layout?.chart_order;
    let ids = Array.isArray(order) && order.length > 0
      ? order.map((id) => String(id))
      : charts.map((c) => String(c.id));
    const chartIdStr = String(chartId);
    let idx = ids.indexOf(chartIdStr);
    if (idx < 0 && charts.some((c) => String(c.id) === chartIdStr)) {
      ids = charts.map((c) => String(c.id));
      idx = ids.indexOf(chartIdStr);
    }
    if (idx <= 0) return;
    [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
    await reorderCharts(ids);
  }, [selectedDashboardId, selectedDashboard, reorderCharts]);

  const moveChartDown = useCallback(async (chartId) => {
    if (!selectedDashboardId || !selectedDashboard) return;
    const charts = selectedDashboard.charts || [];
    if (charts.length === 0) return;
    const order = selectedDashboard.layout?.chart_order;
    let ids = Array.isArray(order) && order.length > 0
      ? order.map((id) => String(id))
      : charts.map((c) => String(c.id));
    const chartIdStr = String(chartId);
    let idx = ids.indexOf(chartIdStr);
    if (idx < 0 && charts.some((c) => String(c.id) === chartIdStr)) {
      ids = charts.map((c) => String(c.id));
      idx = ids.indexOf(chartIdStr);
    }
    if (idx < 0 || idx >= ids.length - 1) return;
    [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
    await reorderCharts(ids);
  }, [selectedDashboardId, selectedDashboard, reorderCharts]);

  const addDashboardFilter = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId) {
      setStatus({ type: "error", message: "Select a dashboard" });
      return;
    }
    setStatus(initialState);
    try {
      const payload = {
        definition: buildDashboardFilters(),
      };
      if (!payload.definition.filters || !payload.definition.filters.length) {
        setStatus({ type: "error", message: "Add at least one filter" });
        return;
      }
      const created = await api.apiFetch(`/dashboards/${selectedDashboardId}/filters`, {
        token,
        method: "POST",
        body: payload,
      });
      setDashboards((prev) =>
        prev.map((item) =>
          item.id === selectedDashboardId
            ? { ...item, filters: [...(item.filters || []), created] }
            : item
        )
      );
      setDashboardFilters({ ...emptyChartFilters });
      setStatus({ type: "success", message: "Filter added" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const removeDashboardFilter = async (filterId) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/filters/${filterId}`, {
        token,
        method: "DELETE",
      });
      setDashboards((prev) =>
        prev.map((item) =>
          item.id === selectedDashboardId
            ? {
                ...item,
                filters: (item.filters || []).filter((filter) => filter.id !== filterId),
              }
            : item
        )
      );
      setStatus({ type: "success", message: "Filter removed" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const deriveAggregation = (options) => {
    const aggregationValue = options?.aggregation || {};
    return {
      groupBy: Array.isArray(aggregationValue.group_by)
        ? aggregationValue.group_by.join(", ")
        : "",
      metricField: "",
      metricOp: "sum",
      metricAlias: "",
      metrics: Array.isArray(aggregationValue.metrics) ? aggregationValue.metrics : [],
    };
  };

  const buildChartMapping = () => {
    const mapping = {};
    if (["line", "bar", "horizontal_bar", "area", "composed", "bar_normalized", "horizontal_bar_normalized"].includes(chartForm.chartType)) {
      if (chartMapping.x) mapping.x = chartMapping.x;
      if (chartMapping.y?.trim()) mapping.y = chartMapping.y.trim();
      if (chartMapping.series) mapping.series = chartMapping.series;
      if (chartMapping.x_trunc) mapping.x_trunc = chartMapping.x_trunc;
    } else if (chartForm.chartType === "scatter") {
      if (chartMapping.x) mapping.x = chartMapping.x;
      if (chartMapping.y?.trim()) mapping.y = chartMapping.y.trim();
      if (chartMapping.series) mapping.series = chartMapping.series;
    } else if (["pie", "funnel", "wordcloud"].includes(chartForm.chartType)) {
      if (chartMapping.label) mapping.label = chartMapping.label;
      if (chartMapping.value) mapping.value = chartMapping.value;
    } else if (chartForm.chartType === "metric") {
      if (chartMapping.value?.trim()) mapping.value = chartMapping.value.trim();
    } else if (chartForm.chartType === "table") {
      const columns = chartMapping.columns
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (columns.length) mapping.columns = columns;
      if (chartMapping.group_by?.trim()) mapping.group_by = chartMapping.group_by.trim();
      const aggCols = (chartMapping.agg_columns || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (aggCols.length) mapping.agg_columns = aggCols;
    } else if (chartForm.chartType === "pivot_table") {
      if (chartMapping.pivot_rows) mapping.pivot_rows = chartMapping.pivot_rows;
      if (chartMapping.pivot_cols) mapping.pivot_cols = chartMapping.pivot_cols;
      if (chartMapping.pivot_value?.trim()) mapping.pivot_value = chartMapping.pivot_value.trim();
    }
    // column_labels применяются ко всем типам
    const colLabels = chartMapping.column_labels || {};
    if (Object.keys(colLabels).length > 0) mapping.column_labels = colLabels;
    return mapping;
  };

  const buildChartFilters = () => {
    const items = chartFilters?.items ?? [];
    const filters = items
      .map((item) => {
        const field = item.field.trim();
        const op = item.op;
        if (!field || !op) {
          return null;
        }
        if (op === "is_null" || op === "not_null") {
          return { field, op };
        }
        if (op === "between") {
          return { field, op, value: [item.value, item.valueTo] };
        }
        if (op === "in" || op === "not_in" || op === "notin") {
          const values = item.value
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
          return { field, op, value: values };
        }
        return { field, op, value: item.value };
      })
      .filter(Boolean);

    if (!filters.length) {
      return {};
    }
    return { logic: chartFilters?.logic ?? "and", filters };
  };

  const buildDashboardFilters = () => {
    const filters = dashboardFilters.items
      .map((item) => {
        const field = item.field.trim();
        const op = item.op;
        if (!field || !op) {
          return null;
        }
        if (op === "is_null" || op === "not_null") {
          return { field, op };
        }
        if (op === "between") {
          return { field, op, value: [item.value, item.valueTo] };
        }
        if (op === "in" || op === "not_in" || op === "notin") {
          const values = item.value
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
          return { field, op, value: values };
        }
        return { field, op, value: item.value };
      })
      .filter(Boolean);

    if (!filters.length) {
      return {};
    }
    return { logic: dashboardFilters.logic, filters };
  };

  const buildChartOptions = () => {
    const groupByList = aggregation.groupBy
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const metrics = aggregation?.metrics ?? [];
    if (!groupByList.length && !metrics.length) {
      return {};
    }
    return {
      aggregation: {
        group_by: groupByList,
        metrics,
      },
    };
  };

  const startEditChart = (chart) => {
    const datasetId = chart.dataset_id || "";
    setChartForm({
      mode: "edit",
      chartId: chart.id,
      name: chart.name || "",
      datasetId,
      chartType: chart.chart_type || "line",
      tags: chart.tags || [],
    });
    if (datasetId) loadChartColumns(datasetId);
    setAggregation(deriveAggregation(chart.options || {}));
    const mapping = chart.mapping || {};
    const colLabels = mapping.column_labels || {};
    if (["pie", "funnel", "wordcloud"].includes(chart.chart_type)) {
      setChartMapping({ ...emptyChartMapping, label: mapping.label || "", value: mapping.value || "", column_labels: colLabels });
    } else if (chart.chart_type === "table") {
      const columns = Array.isArray(mapping.columns) ? mapping.columns.join(", ") : mapping.columns || "";
      const aggColumns = Array.isArray(mapping.agg_columns) ? mapping.agg_columns.join(", ") : mapping.agg_columns || "";
      setChartMapping({ ...emptyChartMapping, columns, group_by: mapping.group_by || "", agg_columns: aggColumns, column_labels: colLabels });
    } else if (chart.chart_type === "pivot_table") {
      setChartMapping({ ...emptyChartMapping, pivot_rows: mapping.pivot_rows || "", pivot_cols: mapping.pivot_cols || "", pivot_value: mapping.pivot_value || "", column_labels: colLabels });
    } else {
      const yExpr = metricsToYExpression((chart.options || {}).aggregation?.metrics) || mapping.y || "";
      setChartMapping({ ...emptyChartMapping, x: mapping.x || "", y: yExpr, series: mapping.series || "", x_trunc: mapping.x_trunc || "", column_labels: colLabels });
    }
    setChartFilters(api.normalizeFilters(chart.local_filters, emptyChartFilters));
    const savedConfig = chart.config && Object.keys(chart.config).length > 0 ? chart.config : {};
    setChartConfig({
      ...emptyChartConfig,
      ...savedConfig,
      labels: { ...emptyChartConfig.labels, ...(savedConfig.labels || {}) },
      colors: {
        ...emptyChartConfig.colors,
        ...(savedConfig.colors || {}),
        gradient: { ...emptyChartConfig.colors.gradient, ...(savedConfig.colors?.gradient || {}) },
      },
      hierarchy: { ...emptyChartConfig.hierarchy, ...(savedConfig.hierarchy || {}) },
    });
    setChartsTab("create");
  };

  const resetChartForm = () => {
    setChartForm(emptyChartForm);
    setAggregation(emptyAggregation);
    setChartMapping({ ...emptyChartMapping });
    setChartFilters({ ...emptyChartFilters });
    setChartConfig({ ...emptyChartConfig });
    setChartFormPreviewData(null);
  };

  const submitChart = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId) {
      setStatus({ type: "error", message: "Select a dashboard first" });
      return;
    }
    const isBarLine = ["line", "bar", "horizontal_bar", "area", "composed"].includes(chartForm.chartType);
    if (isBarLine) {
      if (!chartMapping.x?.trim()) {
        setStatus({ type: "error", message: "Укажите поле по оси X (категории)." });
        return;
      }
      if (!chartMapping.y?.trim()) {
        setStatus({
          type: "error",
          message: "Укажите выражение по Y или имя поля для сырых данных.",
        });
        return;
      }
      const { metrics } = parseYExpression(chartMapping.y);
      if (!metrics.length) {
        setStatus({
          type: "error",
          message: "Неверное выражение Y. Используйте: имя поля, count(поле), sum(поле), avg(поле), min(поле), max(поле).",
        });
        return;
      }
    }
    setStatus(initialState);
    try {
      const payload = {
        name: chartForm.name.trim(),
        chart_type: chartForm.chartType,
        dataset_id: chartForm.datasetId.trim() || null,
        mapping: buildChartMapping(),
        local_filters: buildChartFilters(),
        options: buildChartOptions(),
      };
      if (chartForm.mode === "edit") {
        const updated = await api.apiFetch(
          `/dashboards/${selectedDashboardId}/charts/${chartForm.chartId}`,
          {
            token,
            method: "PATCH",
            body: payload,
          }
        );
        setDashboards((prev) =>
          prev.map((item) =>
            item.id === selectedDashboardId
              ? {
                  ...item,
                  charts: (item.charts || []).map((chart) =>
                    chart.id === updated.id ? updated : chart
                  ),
                }
              : item
          )
        );
        setStatus({ type: "success", message: "Chart updated" });
      } else {
        const created = await api.apiFetch(`/dashboards/${selectedDashboardId}/charts`, {
          token,
          method: "POST",
          body: payload,
        });
        const newChartOrder = [...(selectedDashboard?.layout?.chart_order || []), created.id];
        setDashboards((prev) =>
          prev.map((item) =>
            item.id === selectedDashboardId
              ? {
                  ...item,
                  charts: [...(item.charts || []), created],
                  layout: { ...item.layout, chart_order: newChartOrder },
                }
              : item
          )
        );
        await api.apiFetch(`/dashboards/${selectedDashboardId}`, {
          token,
          method: "PATCH",
          body: { layout: { ...selectedDashboard?.layout, chart_order: newChartOrder } },
        });
        setStatus({ type: "success", message: "Chart created" });
      }
      resetChartForm();
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const submitChartDefinition = async (event) => {
    event.preventDefault();
    const isBarLine = ["line", "bar", "horizontal_bar", "area", "composed"].includes(chartForm.chartType);
    if (isBarLine) {
      if (!chartMapping.x?.trim()) {
        setStatus({ type: "error", message: "Укажите поле по оси X (категории)." });
        return;
      }
      if (!chartMapping.y?.trim()) {
        setStatus({
          type: "error",
          message: "Укажите выражение по Y или имя поля для сырых данных.",
        });
        return;
      }
      const { metrics } = parseYExpression(chartMapping.y);
      if (!metrics.length) {
        setStatus({
          type: "error",
          message: "Неверное выражение Y. Используйте: имя поля, count(поле), sum(поле), avg(поле), min(поле), max(поле).",
        });
        return;
      }
    }
    if (chartForm.chartType === "metric") {
      if (!chartMapping.value?.trim()) {
        setStatus({ type: "error", message: "Укажите выражение: avg(поле), sum(поле), count(поле) и т.д." });
        return;
      }
      const { metrics } = parseYExpression(chartMapping.value.trim());
      if (!metrics.length) {
        setStatus({
          type: "error",
          message: "Неверное выражение. Используйте: count(поле), sum(поле), avg(поле), min(поле), max(поле).",
        });
        return;
      }
    }
    setStatus(initialState);
    const effectiveChartType =
      chartForm.chartType === "bar" && chartForm.barOrientation === "horizontal"
        ? "horizontal_bar"
        : chartForm.chartType;
    try {
      const payload = {
        name: chartForm.name.trim(),
        chart_type: effectiveChartType,
        dataset_id: chartForm.datasetId.trim() || null,
        mapping: buildChartMapping(),
        options: buildChartOptions(),
        config: chartConfig,
        tag_ids: (chartForm.tags || []).map((t) => t.id),
      };
      if (chartForm.mode === "edit") {
        const updated = await api.apiFetch(`/charts/${chartForm.chartId}`, {
          token,
          method: "PATCH",
          body: payload,
        });
        setCharts((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c))
        );
        setStatus({ type: "success", message: "Чарт обновлён" });
      } else {
        const created = await api.apiFetch("/charts/", {
          token,
          method: "POST",
          body: payload,
        });
        setCharts((prev) => [created, ...prev]);
        setStatus({ type: "success", message: "Чарт создан" });
      }
      resetChartForm();
      setChartsTab("list");
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const startEditChartDefinition = (chart) => {
    const ct = chart.chart_type || "line";
    setChartForm({
      mode: "edit",
      chartId: chart.id,
      name: chart.name || "",
      datasetId: chart.dataset_id || "",
      chartType: ct === "horizontal_bar" ? "bar" : ct,
      barOrientation: ct === "horizontal_bar" ? "horizontal" : "vertical",
      tags: chart.tags || [],
    });
    if (chart.dataset_id) loadChartColumns(chart.dataset_id);
    setAggregation(deriveAggregation(chart.options || {}));
    const mapping = chart.mapping || {};
    const colLabels = mapping.column_labels || {};
    if (["pie", "funnel", "wordcloud"].includes(chart.chart_type)) {
      setChartMapping({ ...emptyChartMapping, label: mapping.label || "", value: mapping.value || "", column_labels: colLabels });
    } else if (chart.chart_type === "metric") {
      setChartMapping({ ...emptyChartMapping, value: mapping.value || "", column_labels: colLabels });
    } else if (chart.chart_type === "table") {
      const columns = Array.isArray(mapping.columns) ? mapping.columns.join(", ") : mapping.columns || "";
      const aggColumns = Array.isArray(mapping.agg_columns) ? mapping.agg_columns.join(", ") : mapping.agg_columns || "";
      setChartMapping({ ...emptyChartMapping, columns, group_by: mapping.group_by || "", agg_columns: aggColumns, column_labels: colLabels });
    } else if (chart.chart_type === "pivot_table") {
      setChartMapping({ ...emptyChartMapping, pivot_rows: mapping.pivot_rows || "", pivot_cols: mapping.pivot_cols || "", pivot_value: mapping.pivot_value || "", column_labels: colLabels });
    } else {
      const yExpr = metricsToYExpression((chart.options || {}).aggregation?.metrics) || mapping.y || "";
      setChartMapping({ ...emptyChartMapping, x: mapping.x || "", y: yExpr, series: mapping.series || "", x_trunc: mapping.x_trunc || "", column_labels: colLabels });
    }
    const savedConfig = chart.config && Object.keys(chart.config).length > 0 ? chart.config : {};
    setChartConfig({
      ...emptyChartConfig,
      ...savedConfig,
      labels: { ...emptyChartConfig.labels, ...(savedConfig.labels || {}) },
      colors: {
        ...emptyChartConfig.colors,
        ...(savedConfig.colors || {}),
        gradient: { ...emptyChartConfig.colors.gradient, ...(savedConfig.colors?.gradient || {}) },
      },
      hierarchy: { ...emptyChartConfig.hierarchy, ...(savedConfig.hierarchy || {}) },
    });
    setChartsTab("create");
  };

  const deleteChartDefinition = (chartId) => {
    showConfirm(
      "Удалить чарт?",
      "Он будет удалён из всех дашбордов. Это действие нельзя отменить.",
      async () => {
        setStatus(initialState);
        try {
          await api.apiFetch(`/charts/${chartId}`, { token, method: "DELETE" });
          setCharts((prev) => prev.filter((c) => c.id !== chartId));
          if (selectedChartForPreview?.id === chartId) {
            setSelectedChartForPreview(null);
            setSelectedChartData(null);
            setChartPreviewModalOpen(false);
          }
          setStatus({ type: "success", message: "Чарт удалён" });
        } catch (error) {
          setStatus({ type: "error", message: api.formatError(error) });
        }
      }
    );
  };

  const addMetric = () => {
    if (!aggregation?.metricOp) return;
    const metric = {
      field: aggregation.metricField || "*",
      op: aggregation.metricOp,
    };
    if (aggregation.metricAlias) {
      metric.as = aggregation.metricAlias;
    }
    setAggregation((prev) => ({
      ...prev,
      metrics: [...(prev?.metrics ?? []), metric],
      metricField: "",
      metricAlias: "",
    }));
  };

  const removeMetric = (index) => {
    setAggregation((prev) => ({
      ...prev,
      metrics: (prev?.metrics ?? []).filter((_, idx) => idx !== index),
    }));
  };

  /** Подставляет агрегацию «количество по полю X» и поле Y = count. Эквивалент Y = count(X). */
  const setCountByXField = (xField) => {
    const field = (xField || "").trim();
    if (!field) return;
    setAggregation((prev) => ({
      ...prev,
      groupBy: field,
      metrics: [{ field: "*", op: "count", as: "count" }],
      metricField: "",
      metricAlias: "",
    }));
    setChartMapping((prev) => ({ ...prev, y: "count" }));
  };

  const addChartFilter = () => {
    setChartFilters((prev) => ({
      ...prev,
      items: [...(prev?.items ?? []), { ...emptyFilterItem }],
    }));
  };

  const updateChartFilter = (index, field, value) => {
    setChartFilters((prev) => ({
      ...prev,
      items: (prev?.items ?? []).map((item, idx) =>
        idx === index ? { ...item, [field]: value } : item
      ),
    }));
  };

  const removeChartFilter = (index) => {
    setChartFilters((prev) => ({
      ...prev,
      items: (prev?.items ?? []).filter((_, idx) => idx !== index),
    }));
  };

  const addDashboardFilterItem = () => {
    setDashboardFilters((prev) => ({
      ...prev,
      items: [...(prev?.items ?? []), { ...emptyFilterItem }],
    }));
  };

  const updateDashboardFilterItem = (index, field, value) => {
    setDashboardFilters((prev) => ({
      ...prev,
      items: (prev?.items ?? []).map((item, idx) =>
        idx === index ? { ...item, [field]: value } : item
      ),
    }));
  };

  const removeDashboardFilterItem = (index) => {
    setDashboardFilters((prev) => ({
      ...prev,
      items: (prev?.items ?? []).filter((_, idx) => idx !== index),
    }));
  };

  const applyAggregation = () => {
    const options = api.parseJsonSafe(chartForm.options, {});
    const groupByList = aggregation.groupBy
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    options.aggregation = {
      group_by: groupByList,
      metrics: aggregation.metrics,
    };
    setChartForm((prev) => ({
      ...prev,
      options: api.toJsonText(options, "{}"),
    }));
    setStatus({ type: "success", message: "Aggregation applied to options" });
  };

  const loadAggregation = () => {
    setAggregation(deriveAggregation(chartForm.options));
    setStatus({ type: "success", message: "Aggregation loaded from options" });
  };

  const loadChartData = async (chart, refresh = false, cardOnly = false) => {
    if (!selectedDashboardId) return;
    if (!cardOnly) setStatus(initialState);
    const cid = String(chart.id);
    try {
      const data = await api.apiFetch(
        `/dashboards/${selectedDashboardId}/charts/${chart.id}/data?refresh=${refresh}`,
        { token }
      );
      setChartDataMap((prev) => ({ ...prev, [cid]: data }));
      if (!cardOnly) {
        setSelectedChartData(data);
        setSelectedChart(chart);
      } else {
        showSnackbar(refresh ? "Данные обновлены" : "Данные загружены", "success");
      }
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const loadAllChartsData = async (refresh = false) => {
    if (!selectedDashboard?.charts?.length) return;
    setStatus({ type: "", message: "Загрузка графиков…" });
    const order = selectedDashboard?.layout?.chart_order;
    const byId = (c, id) => String(c.id) === String(id);
    let charts = order?.length
      ? order.map((id) => selectedDashboard.charts.find((c) => byId(c, id))).filter(Boolean)
      : selectedDashboard.charts || [];
    if (charts.length === 0 && selectedDashboard.charts?.length)
      charts = selectedDashboard.charts;
    for (const chart of charts) {
      try {
        const data = await api.apiFetch(
          `/dashboards/${selectedDashboardId}/charts/${chart.id}/data?refresh=${refresh}`,
          { token }
        );
        setChartDataMap((prev) => ({ ...prev, [String(chart.id)]: data }));
      } catch (err) {
        setStatus({ type: "error", message: api.formatError(err) });
        break;
      }
    }
    setStatus({ type: "success", message: "Графики загружены" });
  };

  const deleteDashboard = (dashboardId) => {
    showConfirm(
      "Удалить дашборд?",
      "Все чарты на дашборде будут откреплены. Это действие нельзя отменить.",
      async () => {
        setStatus(initialState);
        try {
          await api.apiFetch(`/dashboards/${dashboardId}`, { token, method: "DELETE" });
          setDashboards((prev) => prev.filter((d) => d.id !== dashboardId));
          if (selectedDashboardId === dashboardId) {
            setSelectedDashboardId("");
            setChartDataMap({});
          }
          setStatus({ type: "success", message: "Дашборд удалён" });
        } catch (error) {
          setStatus({ type: "error", message: api.formatError(error) });
        }
      }
    );
  };

  const duplicateDashboard = async (dashboardId) => {
    setStatus(initialState);
    try {
      const copy = await api.apiFetch(`/dashboards/${dashboardId}/duplicate`, {
        token,
        method: "POST",
      });
      setDashboards((prev) => [copy, ...prev]);
      setStatus({ type: "success", message: `Дашборд скопирован: «${copy.name}»` });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const duplicateChart = async (chartId) => {
    try {
      const copy = await api.apiFetch(`/charts/${chartId}/duplicate`, { token, method: "POST" });
      setCharts((prev) => [copy, ...prev]);
      setStatus({ type: "success", message: `Чарт скопирован: «${copy.name}»` });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const removeDashboardChart = async (chartId) => {
    if (!selectedDashboardId) return;
    if (!window.confirm("Удалить этот график с дашборда?")) return;
    setStatus(initialState);
    try {
      await api.apiFetch(
        `/dashboards/${selectedDashboardId}/charts/${chartId}`,
        { token, method: "DELETE" }
      );
      setDashboards((prev) =>
        prev.map((item) =>
          item.id === selectedDashboardId
            ? {
                ...item,
                charts: (item.charts || []).filter((c) => c.id !== chartId),
                layout: {
                  ...item.layout,
                  chart_order: (item.layout?.chart_order || []).filter((id) => String(id) !== String(chartId)),
                },
              }
            : item
        )
      );
      setChartDataMap((prev) => {
        const next = { ...prev };
        delete next[String(chartId)];
        return next;
      });
      if (chartForm.chartId === chartId) {
        resetChartForm();
      }
      setStatus({ type: "success", message: "График удалён" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const addDashboardChart = async (chartId, instanceFilters = {}) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      const dashboard = await api.apiFetch(
        `/dashboards/${selectedDashboardId}/charts`,
        {
          token,
          method: "POST",
          body: { chart_id: chartId, instance_filters: instanceFilters || {} },
        }
      );
      setDashboards((prev) =>
        prev.map((item) => (item.id === selectedDashboardId ? dashboard : item))
      );
      setStatus({ type: "success", message: "График добавлен" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const updateDashboardChartInstance = async (chartId, payload) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      const dashboard = await api.apiFetch(
        `/dashboards/${selectedDashboardId}/charts/${chartId}`,
        {
          token,
          method: "PATCH",
          body: payload,
        }
      );
      setDashboards((prev) =>
        prev.map((item) => (item.id === selectedDashboardId ? dashboard : item))
      );
      setStatus({ type: "success", message: "Настройки графика обновлены" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const resetSourceForm = (type = "postgres") => {
    setSourceForm({
      mode: "create",
      id: "",
      type,
      name: "",
      host: "",
      port: DB_DEFAULT_PORTS[type] || "",
      database: "",
      user: "",
      password: "",
      baseUrl: "",
      apiToken: "",
      tags: [],
    });
  };

  const startEditSource = (source) => {
    const config = source.config || {};
    const defaultPort = DB_DEFAULT_PORTS[source.source_type] || "";
    setSourceForm({
      mode: "edit",
      id: source.id,
      type: source.source_type,
      name: source.name || "",
      host: config.host || "",
      port: config.port ? String(config.port) : defaultPort,
      database: config.database || "",
      user: "",
      password: "",
      baseUrl: config.base_url || "",
      apiToken: "",
      tags: source.tags || [],
    });
  };

  const submitSourceForm = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    try {
      const name = sourceForm.name.trim();
      if (!name) {
        setStatus({ type: "error", message: "Name is required" });
        return;
      }

      if (sourceForm.type === "excel" && sourceForm.mode === "create") {
        const file = event.target.file?.files?.[0];
        if (!file) {
          setStatus({ type: "error", message: "File is required" });
          return;
        }
        const formData = new FormData();
        formData.append("file", file);
        formData.append("name", name);
        const created = await api.apiFetch("/data-sources/excel/upload", {
          token,
          method: "POST",
          body: formData,
        });
        setSources((prev) => [created, ...prev]);
        resetSourceForm();
        setStatus({ type: "success", message: "Excel source created" });
        return;
      }

      const isEdit = sourceForm.mode === "edit";
      let config = {};
      let secrets = null;

      if (DB_SOURCE_TYPES.includes(sourceForm.type)) {
        const host = sourceForm.host.trim();
        const database = sourceForm.database.trim();
        if (!host || !database) {
          setStatus({ type: "error", message: "Host and database are required" });
          return;
        }
        const defaultPort = Number(DB_DEFAULT_PORTS[sourceForm.type]) || 5432;
        const portValue = sourceForm.port.trim();
        const port = portValue ? Number(portValue) : defaultPort;
        config = { host, database, port: Number.isNaN(port) ? defaultPort : port };

        const user = sourceForm.user.trim();
        const password = sourceForm.password;
        if (!isEdit) {
          if (!user || !password) {
            setStatus({ type: "error", message: "User and password are required" });
            return;
          }
          secrets = { user, password };
        } else if (user || password) {
          if (!user || !password) {
            setStatus({
              type: "error",
              message: "Provide both user and password to update secrets",
            });
            return;
          }
          secrets = { user, password };
        }
      } else if (sourceForm.type === "api") {
        const baseUrl = sourceForm.baseUrl.trim();
        if (!baseUrl) {
          setStatus({ type: "error", message: "Base URL is required" });
          return;
        }
        config = { base_url: baseUrl };
        const tokenValue = sourceForm.apiToken.trim();
        if (tokenValue) {
          secrets = { token: tokenValue };
        }
      } else {
        config = {};
      }

      const tagIds = (sourceForm.tags || []).map((t) => t.id);

      if (sourceForm.mode === "edit") {
        const payload = { name, tag_ids: tagIds };
        if (DB_SOURCE_TYPES.includes(sourceForm.type) || sourceForm.type === "api") {
          payload.config = config;
          if (secrets) payload.secrets = secrets;
        } else {
          payload.config = undefined;
        }

        const updated = await api.apiFetch(`/data-sources/${sourceForm.id}`, {
          token,
          method: "PATCH",
          body: payload,
        });
        setSources((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        resetSourceForm();
        setStatus({ type: "success", message: "Data source updated" });
      } else {
        if (sourceForm.type === "excel") {
          setStatus({ type: "error", message: "Excel sources are uploaded separately" });
          return;
        }
        const payload = {
          name,
          source_type: sourceForm.type,
          config,
          secrets,
          tag_ids: tagIds,
        };
        const created = await api.apiFetch("/data-sources/", {
          token,
          method: "POST",
          body: payload,
        });
        setSources((prev) => [created, ...prev]);
        resetSourceForm();
        setStatus({ type: "success", message: "Data source created" });
      }
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const deleteDataSource = (sourceId) => {
    showConfirm(
      "Удалить источник данных?",
      "Все связанные датасеты и чарты будут удалены. Это действие нельзя отменить.",
      async () => {
        setStatus(initialState);
        try {
          await api.apiFetch(`/data-sources/${sourceId}`, {
            token,
            method: "DELETE",
          });
          setSources((prev) => prev.filter((item) => item.id !== sourceId));
          setDatasets((prev) => prev.filter((item) => item.source_id !== sourceId));
          setDatasetForm((prev) =>
            prev.sourceId === sourceId ? { ...prev, sourceId: "" } : prev
          );
          setStatus({ type: "success", message: "Источник данных удалён" });
        } catch (error) {
          setStatus({ type: "error", message: api.formatError(error) });
        }
      }
    );
  };

  const uploadExcel = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    const file = event.target.file.files[0];
    if (!file) {
      setStatus({ type: "error", message: "File is required" });
      return;
    }
    try {
      const formData = new FormData();
      formData.append("file", file);
      const name = event.target.name.value.trim();
      if (name) {
        formData.append("name", name);
      }
      const created = await api.apiFetch("/data-sources/excel/upload", {
        token,
        method: "POST",
        body: formData,
      });
      setSources((prev) => [created, ...prev]);
      event.target.reset();
      setStatus({ type: "success", message: "Excel uploaded" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const submitDatasetForm = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    try {
      const sourceId = datasetForm.sourceId.trim();
      const name = datasetForm.name.trim();
      if (!sourceId && datasetForm.mode !== "edit") {
        setStatus({ type: "error", message: "Source ID is required" });
        return;
      }
      if (!name) {
        setStatus({ type: "error", message: "Name is required" });
        return;
      }

      const definition = {};
      if (datasetForm.datasetType === "sql") {
        const sql = datasetForm.sql.trim();
        if (!sql) {
          setStatus({ type: "error", message: "SQL query is required" });
          return;
        }
        definition.sql = sql;
      } else if (datasetForm.datasetType === "api") {
        const path = datasetForm.apiPath.trim();
        const params = api.normalizeKeyValues(datasetForm.apiParams);
        const headers = api.normalizeKeyValues(datasetForm.apiHeaders);
        const rawJsonBody = datasetForm.apiRawJsonBody.trim();
        const body = api.normalizeKeyValues(datasetForm.apiBody);
        const methodValue = (datasetForm.apiMethod || "GET").toUpperCase();
        definition.method = methodValue;
        if (path) {
          definition.path = path;
        }
        if (Object.keys(params).length) {
          definition.params = params;
        }
        if (Object.keys(headers).length) {
          definition.headers = headers;
        }
        const allowsBody = methodValue !== "GET";
        if (!allowsBody) {
          definition.data = undefined;
          definition.json = undefined;
        } else if (datasetForm.apiBodyMode === "data") {
          if (Object.keys(body).length) {
            definition.data = body;
          }
        } else if (rawJsonBody) {
          try {
            definition.json = JSON.parse(rawJsonBody);
          } catch (error) {
            throw new Error("Invalid JSON body");
          }
        } else if (Object.keys(body).length) {
          definition.json = body;
        }
      } else if (datasetForm.datasetType === "excel") {
        const sheetName = datasetForm.excelSheet.trim();
        if (sheetName) {
          definition.sheet_name = sheetName;
        }
      }

      const rowLimit = datasetForm.rowLimit ? parseInt(datasetForm.rowLimit, 10) : null;

      const tagIds = (datasetForm.tags || []).map((t) => t.id);

      if (datasetForm.mode === "edit") {
        const payload = {
          name,
          definition,
          row_limit: rowLimit,
          tag_ids: tagIds,
        };
        const updated = await api.apiFetch(`/datasets/${datasetForm.id}`, {
          token,
          method: "PATCH",
          body: payload,
        });
        setDatasets((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        resetDatasetForm();
        setStatus({ type: "success", message: "Dataset updated" });
      } else {
        const payload = {
          source_id: sourceId,
          dataset_type: datasetForm.datasetType,
          name,
          definition,
          row_limit: rowLimit,
          tag_ids: tagIds,
        };
        const created = await api.apiFetch("/datasets/", {
          token,
          method: "POST",
          body: payload,
        });
        setDatasets((prev) => [created, ...prev]);
        resetDatasetForm();
        setStatus({ type: "success", message: "Dataset created" });
      }
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const deleteDataset = (datasetId) => {
    showConfirm(
      "Удалить датасет?",
      "Все связанные чарты будут удалены. Это действие нельзя отменить.",
      async () => {
        setStatus(initialState);
        try {
          await api.apiFetch(`/datasets/${datasetId}`, { token, method: "DELETE" });
          setDatasets((prev) => prev.filter((d) => d.id !== datasetId));
          setStatus({ type: "success", message: "Датасет удалён" });
        } catch (error) {
          setStatus({ type: "error", message: api.formatError(error) });
        }
      }
    );
  };

  const previewDataset = async (datasetId) => {
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/datasets/${datasetId}/preview`, {
        token,
        method: "POST",
      });
      setDatasetPreviewMode("dataset");
      setLastPreviewAdHocParams(null);
      setDatasetPreviewData(data);
      setDatasetPreviewPopupOpen(true);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const buildDefinitionFromForm = () => {
    const definition = {};
    if (datasetForm.datasetType === "sql") {
      if (datasetForm.sql.trim()) definition.sql = datasetForm.sql.trim();
    } else if (datasetForm.datasetType === "api") {
      const path = datasetForm.apiPath.trim();
      const params = api.normalizeKeyValues(datasetForm.apiParams);
      const headers = api.normalizeKeyValues(datasetForm.apiHeaders);
      const rawJsonBody = datasetForm.apiRawJsonBody.trim();
      const body = api.normalizeKeyValues(datasetForm.apiBody);
      const methodValue = (datasetForm.apiMethod || "GET").toUpperCase();
      definition.method = methodValue;
      if (path) definition.path = path;
      if (Object.keys(params).length) definition.params = params;
      if (Object.keys(headers).length) definition.headers = headers;
      if (methodValue !== "GET") {
        if (datasetForm.apiBodyMode === "data" && Object.keys(body).length) definition.data = body;
        else if (rawJsonBody) {
          try { definition.json = JSON.parse(rawJsonBody); } catch { /* invalid */ }
        } else if (Object.keys(body).length) definition.json = body;
      }
    } else if (datasetForm.datasetType === "excel") {
      if (datasetForm.excelSheet.trim()) definition.sheet_name = datasetForm.excelSheet.trim();
    }
    const columnTypes = datasetForm.columnTypes || {};
    const filteredTypes = Object.fromEntries(Object.entries(columnTypes).filter(([, v]) => v));
    if (Object.keys(filteredTypes).length) definition.column_types = filteredTypes;
    return definition;
  };

  const PREVIEW_BATCH_SIZE = 50;

  const previewDatasetAdHoc = async () => {
    setStatus(initialState);
    const sourceId = datasetForm.sourceId.trim();
    if (!sourceId) {
      setStatus({ type: "error", message: "Выберите источник" });
      return;
    }
    if (datasetForm.datasetType === "sql" && !datasetForm.sql.trim()) {
      setStatus({ type: "error", message: "Введите SQL-запрос" });
      return;
    }
    try {
      const definition = buildDefinitionFromForm();
      const data = await api.apiFetch("/datasets/preview-ad-hoc", {
        token,
        method: "POST",
        body: { source_id: sourceId, definition, max_rows: PREVIEW_BATCH_SIZE, offset: 0 },
      });
      setLastPreviewAdHocParams({ sourceId, definition });
      setDatasetPreviewMode("ad-hoc");
      setDatasetPreviewData(data);
      setDatasetPreviewPopupOpen(true);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const loadMorePreviewAdHoc = async () => {
    if (!lastPreviewAdHocParams || !datasetPreviewData?.rows) return;
    const offset = datasetPreviewData.rows.length;
    try {
      const data = await api.apiFetch("/datasets/preview-ad-hoc", {
        token,
        method: "POST",
        body: {
          source_id: lastPreviewAdHocParams.sourceId,
          definition: lastPreviewAdHocParams.definition,
          max_rows: PREVIEW_BATCH_SIZE,
          offset,
        },
      });
      setDatasetPreviewData((prev) => ({
        ...prev,
        rows: [...prev.rows, ...(data.rows || [])],
        has_more: data.has_more ?? false,
      }));
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const closeDatasetPreview = () => {
    setDatasetPreviewPopupOpen(false);
    setDatasetPreviewMode(null);
    setLastPreviewAdHocParams(null);
  };

  const testDataSource = async (sourceId) => {
    try {
      const result = await api.apiFetch(`/data-sources/${sourceId}/test`, {
        token,
        method: "POST",
      });
      console.log(result)
      if (result?.ok) {
        showSnackbar("Подключение успешно", "success");
      } else {
        showSnackbar(`Ошибка: ${result?.error || "неизвестная ошибка"}`, "error");
      }
    } catch (error) {
      showSnackbar(`Ошибка: ${api.formatError(error)}`, "error");
    }
  };

  const exportDatasetCsv = async (dataset) => {
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/datasets/${dataset.id}/preview`, {
        token,
        method: "POST",
      });
      const rows = data?.rows || [];
      const columns = data?.columns || (rows[0] ? Object.keys(rows[0]) : []);
      if (!rows.length) {
        setStatus({ type: "error", message: "Нет данных для экспорта" });
        return;
      }
      const escape = (val) => {
        if (val === null || val === undefined) return "";
        const s = String(val);
        return s.includes(",") || s.includes('"') || s.includes("\n")
          ? `"${s.replace(/"/g, '""')}"`
          : s;
      };
      const csv = [
        columns.join(","),
        ...rows.map((row) => columns.map((col) => escape(row[col])).join(",")),
      ].join("\n");
      const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${dataset.name || "dataset"}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const refreshDataset = async (datasetId) => {
    setStatus(initialState);
    try {
      await api.apiFetch(`/datasets/${datasetId}/refresh`, {
        token,
        method: "POST",
      });
      setStatus({ type: "success", message: "Данные обновлены" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const loadSourceTables = async (sourceId) => {
    if (!sourceId) return;
    try {
      const data = await api.apiFetch(`/data-sources/${sourceId}/tables`, { token });
      setSourceTables(data);
    } catch (error) {
      // Игнорируем ошибку в таблицах, чтобы не сбивать общий статус
      console.error("Failed to load source tables", error);
    }
  };

  const createUser = async (event) => {
    event.preventDefault();
    setStatus(initialState);
    try {
      const tagsRaw = (event.target.tags && event.target.tags.value) ? event.target.tags.value : "";
      const tags = tagsRaw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      const isEdit = adminUserForm.mode === "edit";
      if (isEdit) {
        const payload = {
          email: event.target.email.value.trim(),
          user_type: event.target.user_type.value,
          is_admin: event.target.is_admin.checked,
          full_name: event.target.full_name.value.trim() || null,
          bitrix_user_id: event.target.bitrix_user_id.value.trim() || null,
          is_active: event.target.is_active.checked,
          tags,
        };
        const pwd = event.target.password.value;
        if (pwd) payload.password = pwd;
        const updated = await api.apiFetch(`/admin/users/${adminUserForm.id}`, {
          token,
          method: "PATCH",
          body: payload,
        });
        setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
        resetAdminUserForm();
        setStatus({ type: "success", message: "Пользователь обновлён" });
      } else {
        const payload = {
          email: event.target.email.value.trim(),
          password: event.target.password.value,
          user_type: event.target.user_type.value,
          is_admin: event.target.is_admin.checked,
          full_name: event.target.full_name.value.trim() || null,
          bitrix_user_id: event.target.bitrix_user_id.value.trim() || null,
          is_active: event.target.is_active.checked,
          tags,
        };
        const created = await api.apiFetch("/admin/users/", {
          token,
          method: "POST",
          body: payload,
        });
        setUsers((prev) => [created, ...prev]);
        resetAdminUserForm();
        setStatus({ type: "success", message: "Пользователь создан" });
      }
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const grantAccessBulk = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId) return;
    const form = event.target;
    const role = form.role.value;
    if (!accessSelectedUserIds.length) {
      setStatus({ type: "error", message: "Выберите хотя бы одного пользователя" });
      return;
    }
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access/bulk`, {
        token,
        method: "POST",
        body: { user_ids: accessSelectedUserIds, role },
      });
      setAccessSelectedUserIds([]);
      await loadDashboardAccess(selectedDashboardId);
      setStatus({ type: "success", message: "Доступ выдан" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const revokeAccess = async (userId) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access/${userId}`, {
        token,
        method: "DELETE",
      });
      setDashboardAccess((prev) => prev.filter((item) => item.user_id !== userId));
      setStatus({ type: "success", message: "Доступ снят" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const addDashboardTag = async (event) => {
    event.preventDefault();
    if (!selectedDashboardId) return;
    const form = event.target;
    const tag = (form.tag?.value || "").trim().toLowerCase();
    if (!tag) {
      setStatus({ type: "error", message: "Введите тег" });
      return;
    }
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/dashboards/${selectedDashboardId}/tags`, {
        token,
        method: "POST",
        body: { tag },
      });
      setDashboardTags((prev) => [data, ...prev]);
      form.tag.value = "";
      setStatus({ type: "success", message: "Тег дашборда добавлен" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const revokeDashboardTag = async (tagId) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/tags/${tagId}`, {
        token,
        method: "DELETE",
      });
      setDashboardTags((prev) => prev.filter((t) => t.id !== tagId));
      setStatus({ type: "success", message: "Тег дашборда удалён" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const revokeTagAccess = async (tagAccessId) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access/tags/${tagAccessId}`, {
        token,
        method: "DELETE",
      });
      setDashboardTagAccess((prev) => prev.filter((a) => a.id !== tagAccessId));
      await loadDashboardAccess(selectedDashboardId);
      setStatus({ type: "success", message: "Доступ по тегу снят" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const updateTagAccessRole = async (tag, role) => {
    if (!selectedDashboardId) return;
    setStatus(initialState);
    try {
      await api.apiFetch(`/dashboards/${selectedDashboardId}/access/tags`, {
        token,
        method: "POST",
        body: { tag, role },
      });
      await loadDashboardTagAccess(selectedDashboardId);
      setStatus({ type: "success", message: "Роль по тегу обновлена" });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const resetAdminUserForm = () => {
    setAdminUserForm({
      mode: "create",
      id: "",
      email: "",
      password: "",
      full_name: "",
      bitrix_user_id: "",
      user_type: "client",
      is_admin: false,
      is_active: true,
      tags: "",
    });
  };

  const loginAsUser = async (userId) => {
    setStatus(initialState);
    try {
      const data = await api.apiFetch(`/admin/users/${userId}/login-as`, {
        token,
        method: "POST",
      });
      api.setStoredToken(data.access_token);
      setCurrentUser(data.user);
      setToken(data.access_token);
      setView("dashboards");
      setStatus({ type: "success", message: `Вошли как ${data.user.email}` });
    } catch (error) {
      setStatus({ type: "error", message: api.formatError(error) });
    }
  };

  const startEditUser = (user) => {
    setAdminUserForm({
      mode: "edit",
      id: user.id,
      email: user.email || "",
      password: "",
      full_name: user.full_name || "",
      bitrix_user_id: user.bitrix_user_id || "",
      user_type: user.user_type || "client",
      is_admin: Boolean(user.is_admin),
      is_active: Boolean(user.is_active),
      tags: (user.tags || []).join(", "),
    });
  };

  const resetDatasetForm = () => {
    setDatasetForm(createDatasetFormState());
  };

  const startEditDataset = (dataset) => {
    const definition = dataset.definition || {};
    const datasetType = dataset.dataset_type;
    const apiMethod = (definition.method || "GET").toUpperCase();
    const apiBodyMode = definition.data ? "data" : "json";
    let apiRawJsonBody = "";
    let apiBody = [{ ...emptyKeyValue }];

    if (datasetType === "api") {
      if (apiBodyMode === "data") {
        apiBody = api.keyValuesFromObject(definition.data);
      } else if (definition.json !== undefined) {
        if (
          definition.json &&
          typeof definition.json === "object" &&
          !Array.isArray(definition.json)
        ) {
          apiBody = api.keyValuesFromObject(definition.json);
        } else {
          apiRawJsonBody = JSON.stringify(definition.json, null, 2);
        }
      }
    }

    setDatasetForm({
      mode: "edit",
      id: dataset.id,
      sourceId: dataset.source_id,
      datasetType,
      name: dataset.name || "",
      sql: datasetType === "sql" ? definition.sql || "" : "",
      apiMethod,
      apiPath: definition.path || "",
      apiParams: api.keyValuesFromObject(definition.params),
      apiHeaders: api.keyValuesFromObject(definition.headers),
      apiBody,
      apiBodyMode,
      apiRawJsonBody,
      excelSheet: datasetType === "excel" ? definition.sheet_name || "" : "",
      rowLimit: dataset.row_limit != null ? String(dataset.row_limit) : "",
      columnTypes: definition.column_types || {},
      tags: dataset.tags || [],
    });
  };

  const useSourceForDataset = (source) => {
    const map = { postgres: "sql", api: "api", excel: "excel" };
    const nextType = map[source.source_type] || "sql";
    setDatasetForm({
      ...createDatasetFormState(),
      sourceId: source.id,
      datasetType: nextType,
    });
    setSelectedChartData(null);
    if (source.source_type === "postgres") {
      loadSourceTables(source.id);
    } else {
      setSourceTables([]);
    }
  };

  const useTableInSql = (table) => {
    if (datasetForm.datasetType !== "sql") {
      return;
    }
    const qualifiedName = table.schema
      ? `"${table.schema}"."${table.name}"`
      : `"${table.name}"`;
    const template = `select * from ${qualifiedName}\nlimit 100`;
    setDatasetForm((prev) => ({
      ...prev,
      sql: template,
    }));
  };

  const publicLink = selectedDashboard?.public_token
    ? `${window.location.origin}/public/${selectedDashboard.public_token}`
    : "";
  const apiBodyAllowed = datasetForm.apiMethod !== "GET";
  const datasetColumns =
    (chartDatasetColumns ?? []).length > 0
      ? (chartDatasetColumns ?? [])
      : Array.isArray(selectedChartDataset?.columns?.columns)
      ? selectedChartDataset.columns.columns
      : Array.isArray(selectedChartDataset?.columns)
      ? selectedChartDataset.columns
      : [];

  const ctx = {
    token,
    currentUser,
    status,
    setStatus,
    showSnackbar,
    view,
    setView,
    dashboards,
    setDashboards,
    sources,
    setSources,
    datasets,
    setDatasets,
    users,
    setUsers,
    dashboardAccess,
    setDashboardAccess,
    dashboardTags,
    setDashboardTags,
    dashboardTagAccess,
    setDashboardTagAccess,
    accessUsersList,
    setAccessUsersList,
    allTagsForAccess,
    setAllTagsForAccess,
    accessAddUserId,
    setAccessAddUserId,
    accessAddRole,
    setAccessAddRole,
    accessByTagTag,
    setAccessByTagTag,
    accessByTagRole,
    setAccessByTagRole,
    showCreateDashboardModal,
    setShowCreateDashboardModal,
    dashboardRightOpen,
    setDashboardRightOpen,
    settingsTab,
    setSettingsTab,
    accordionOpen,
    setAccordionOpen,
    toggleAccordion,
    toggleChartAccordion,
    chartSectionOpen,
    setChartSectionOpen,
    toggleChartSection,
    chartDatasetColumns,
    setChartDatasetColumns,
    chartDatasetColumnsLoading,
    chartDatasetColumnsError,
    loadChartColumns,
    openChartDatasetPreview,
    closeChartDatasetPreview,
    chartDatasetPreviewOpen,
    chartDatasetPreviewDatasetId,
    chartDatasetPreviewCache,
    datasetColumns,
    tableColumnsDropdownOpen,
    setTableColumnsDropdownOpen,
    tableColumnsSearch,
    setTableColumnsSearch,
    tableColumnsDropdownRef,
    yFieldsDropdownOpen,
    setYFieldsDropdownOpen,
    yFieldsSearch,
    setYFieldsSearch,
    yFieldsDropdownRef,
    pieLabelDropdownOpen,
    setPieLabelDropdownOpen,
    pieLabelSearch,
    setPieLabelSearch,
    pieLabelDropdownRef,
    dashboardTagFilter,
    setDashboardTagFilter,
    sourceTables,
    setSourceTables,
    sourcesTab,
    setSourcesTab,
    sourcesTypeFilter,
    setSourcesTypeFilter,
    charts,
    setCharts,
    chartsTab,
    setChartsTab,
    selectedChartForPreview,
    setSelectedChartForPreview,
    loadCharts,
    loadChartPreviewData,
    loadChartPreviewAdHoc,
    chartFormPreviewData,
    chartPreviewModalOpen,
    setChartPreviewModalOpen,
    closeChartPreviewModal: () => setChartPreviewModalOpen(false),
    submitChartDefinition,
    chartConfig,
    setChartConfig,
    startEditChartDefinition,
    deleteChartDefinition,
    duplicateChart,
    datasetsTab,
    setDatasetsTab,
    datasetsSourceFilter,
    setDatasetsSourceFilter,
    excelSheets,
    setExcelSheets,
    datasetPreviewPopupOpen,
    setDatasetPreviewPopupOpen,
    datasetPreviewData,
    setDatasetPreviewData,
    datasetPreviewMode,
    loadMorePreviewAdHoc,
    closeDatasetPreview,
    adminTab,
    setAdminTab,
    activityUserId,
    setActivityUserId,
    userActivityLogs,
    setUserActivityLogs,
    adminUserForm,
    setAdminUserForm,
    adminTagFilter,
    setAdminTagFilter,
    adminRoleFilter,
    setAdminRoleFilter,
    adminActiveFilter,
    setAdminActiveFilter,
    sourceForm,
    setSourceForm,
    datasetForm,
    setDatasetForm,
    selectedDashboardId,
    setSelectedDashboardId,
    selectedChartData,
    setSelectedChartData,
    dashboardCreateForm,
    setDashboardCreateForm,
    dashboardForm,
    setDashboardForm,
    chartForm,
    setChartForm,
    aggregation,
    setAggregation,
    chartMapping,
    setChartMapping,
    chartFilters,
    setChartFilters,
    dashboardFilters,
    setDashboardFilters,
    selectedChart,
    setSelectedChart,
    chartDataMap,
    setChartDataMap,
    chartPreferences,
    setChartPreferences,
    dashboardMySettings,
    saveDashboardMySettings,
    dashboardDisplaySettings,
    saveDashboardDisplaySettings,
    saveColsPreset,
    selectedDashboard,
    dashboardTagsList,
    filteredDashboards,
    filteredSources,
    filteredDatasets,
    orderedCharts,
    selectedChartDataset,
    selectedSource,
    datasetTypeLocked,
    adminTagsList,
    filteredAdminUsers,
    isAdmin,
    publicLink,
    apiBodyAllowed,
    emptyKeyValue,
    emptyChartMapping,
    emptyAggregation,
    emptyFilterItem,
    dashboardsLoading,
    dashboardsError,
    sourcesLoading,
    sourcesError,
    datasetsLoading,
    datasetsError,
    chartsLoading,
    chartsError,
    usersLoading,
    usersError,
    sidebarOpen,
    setSidebarOpen,
    loadDashboards,
    loadSources,
    loadDatasets,
    loadUsers,
    loadDashboardAccess,
    loadDashboardTags,
    loadDashboardTagAccess,
    loadAccessUsersList,
    loadAllTagsForAccess,
    loadUserActivity,
    createDashboard,
    updateDashboard,
    deleteDashboard,
    duplicateDashboard,
    removeDashboardChart,
    addDashboardChart,
    updateDashboardChartInstance,
    togglePublicDashboard,
    copyPublicLink,
    setChartSpan,
    setChartHeight,
    setChartDisplayName,
    reorderCharts,
    saveGridLayout,
    moveChartUp,
    moveChartDown,
    addDashboardFilter,
    removeDashboardFilter,
    addDashboardFilterItem,
    updateDashboardFilterItem,
    removeDashboardFilterItem,
    dashboardChartEdit,
    setDashboardChartEdit,
    addDashboardTag,
    revokeDashboardTag,
    grantAccessByTag,
    updateTagAccessRole,
    revokeTagAccess,
    grantAccessSingle,
    updateAccessRole,
    revokeAccess,
    startEditChart,
    resetChartForm,
    submitChart,
    loadChartData,
    loadAllChartsData,
    addMetric,
    removeMetric,
    setCountByXField,
    startEditSource,
    resetSourceForm,
    submitSourceForm,
    deleteDataSource,
    startEditDataset,
    resetDatasetForm,
    submitDatasetForm,
    deleteDataset,
    previewDataset,
    previewDatasetAdHoc,
    refreshDataset,
    testDataSource,
    exportDatasetCsv,
    PREVIEW_BATCH_SIZE,
    useTableInSql,
    loadSourceTables,
    startEditUser,
    resetAdminUserForm,
    createUser,
    loginAsUser,
  };

  if (!token) {
    return (
      <LoginPage
        onLogin={handleLogin}
        onBitrixLogin={handleBitrixLogin}
        snackbars={snackbars}
        onDismissSnackbar={dismissSnackbar}
      />
    );
  }

  const VIEW_LABELS = {
    faq: "FAQ",
    dashboards: "Дашборды",
    charts: "Чарты",
    datasets: "Датасеты",
    sources: "Источники данных",
    admin: "Администрирование",
  };

  const userRoleLabel = currentUser?.is_admin
    ? "Admin"
    : currentUser?.user_type === "employee"
    ? "Employee"
    : "Client";

  return (
    <div className="app">
      <Snackbar items={snackbars} onDismiss={dismissSnackbar} />
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        detail={confirmState.detail}
        onConfirm={handleConfirm}
        onCancel={hideConfirm}
      />
      <SpotlightSearch
        open={spotlightOpen}
        onClose={() => setSpotlightOpen(false)}
        dashboards={dashboards}
        charts={charts}
        onNavigate={(item) => {
          if (item.type === "dashboard") {
            setView("dashboards");
            setSelectedDashboardId(String(item.id));
          } else {
            setView("charts");
          }
        }}
      />

      <div className="app-body">
        {sidebarOpen && (
          <div
            className="sidebar-mobile-overlay"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}
        <aside className={`app-sidebar${sidebarOpen ? " app-sidebar--open" : ""}${sidebarCollapsed ? " app-sidebar--collapsed" : ""}`}>
          <div className="app-sidebar-logo">
            {sidebarCollapsed
              ? "BI"
              : <><span>BI</span> <span className="app-sidebar-logo-accent">Console</span></>
            }
          </div>

          <nav className="app-sidebar-nav">
            <button
              type="button"
              className={`sidebar-item${view === "faq" ? " active" : ""}`}
              onClick={() => { setView("faq"); setSidebarOpen(false); }}
              data-tooltip={sidebarCollapsed ? "FAQ" : undefined}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              <span className="sidebar-item-label">FAQ</span>
            </button>
            <button
              type="button"
              className={`sidebar-item${view === "dashboards" ? " active" : ""}`}
              onClick={() => { setView("dashboards"); setSidebarOpen(false); }}
              data-tooltip={sidebarCollapsed ? "Дашборды" : undefined}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
              <span className="sidebar-item-label">Дашборды</span>
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  className={`sidebar-item${view === "charts" ? " active" : ""}`}
                  onClick={() => { setView("charts"); setSidebarOpen(false); }}
                  data-tooltip={sidebarCollapsed ? "Чарты" : undefined}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                  <span className="sidebar-item-label">Чарты</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-item${view === "datasets" ? " active" : ""}`}
                  onClick={() => { setView("datasets"); setSidebarOpen(false); }}
                  data-tooltip={sidebarCollapsed ? "Датасеты" : undefined}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>
                  <span className="sidebar-item-label">Датасеты</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-item${view === "sources" ? " active" : ""}`}
                  onClick={() => { setView("sources"); setSidebarOpen(false); }}
                  data-tooltip={sidebarCollapsed ? "Источники данных" : undefined}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
                  <span className="sidebar-item-label">Источники данных</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-item${view === "admin" ? " active" : ""}`}
                  onClick={() => { setView("admin"); setSidebarOpen(false); }}
                  data-tooltip={sidebarCollapsed ? "Администрирование" : undefined}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                  <span className="sidebar-item-label">Администрирование</span>
                </button>
              </>
            )}
          </nav>

          <div className="app-sidebar-spacer" />

          <div className="app-sidebar-footer">
            {currentUser && !sidebarCollapsed && (
              <div className="app-sidebar-user">
                <div className="app-sidebar-user-name">
                  {currentUser.full_name || currentUser.email}
                </div>
                <div className="app-sidebar-user-role">{userRoleLabel}</div>
              </div>
            )}
            <button
              type="button"
              className="app-sidebar-logout"
              onClick={handleLogout}
              data-tooltip={sidebarCollapsed ? "Выйти" : undefined}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              <span className="app-sidebar-logout-label">Выйти</span>
            </button>
          </div>
        </aside>

        {/* Sidebar collapse toggle */}
        <button
          type="button"
          className="sidebar-collapse-btn"
          style={{ left: sidebarCollapsed ? "calc(60px - 11px)" : "calc(240px - 11px)" }}
          onClick={toggleSidebarCollapsed}
          aria-label={sidebarCollapsed ? "Развернуть меню" : "Свернуть меню"}
          title={sidebarCollapsed ? "Развернуть" : "Свернуть"}
        >
          {sidebarCollapsed ? "›" : "‹"}
        </button>

        <div className={`app-main${sidebarCollapsed ? " app-main--sidebar-collapsed" : ""}`}>
          <header className="app-topbar">
            <button
              type="button"
              className="app-topbar-hamburger"
              aria-label="Открыть меню"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6"/>
                <line x1="3" y1="12" x2="21" y2="12"/>
                <line x1="3" y1="18" x2="21" y2="18"/>
              </svg>
            </button>
            <span className="app-topbar-breadcrumb">
              {VIEW_LABELS[view] ?? view}
            </span>
            <div className="app-topbar-right">
              <button
                type="button"
                className="app-topbar-theme-toggle"
                onClick={toggleTheme}
                title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}
                aria-label={theme === "dark" ? "Переключить на светлую тему" : "Переключить на тёмную тему"}
              >
                {theme === "dark" ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="5"/>
                    <line x1="12" y1="1" x2="12" y2="3"/>
                    <line x1="12" y1="21" x2="12" y2="23"/>
                    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
                    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                    <line x1="1" y1="12" x2="3" y2="12"/>
                    <line x1="21" y1="12" x2="23" y2="12"/>
                    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
                    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                  </svg>
                )}
              </button>
              {currentUser && (
                <span className="app-topbar-user">{currentUser.email}</span>
              )}
            </div>
          </header>
          <main className={`app-content${view === "dashboards" ? " app-content--dashboards" : ""}`}>
            <div key={view} className="page-enter">
              {view === "faq" && <FaqPage currentUser={currentUser} />}
              {view === "dashboards" && <DashboardsPage ctx={ctx} />}
              {view === "sources" && isAdmin && <SourcesPage ctx={ctx} />}
              {view === "charts" && isAdmin && <ChartsPage ctx={ctx} />}
              {view === "datasets" && isAdmin && <DatasetsPage ctx={ctx} />}
              {view === "admin" && isAdmin && <AdminPage ctx={ctx} />}
            </div>
          </main>
        </div>
      </div>

      {chartDatasetPreviewOpen && (
        <div className="modal-overlay" onClick={closeChartDatasetPreview} role="dialog" aria-modal="true" aria-labelledby="chart-dataset-preview-title">
          <div className="modal-content dataset-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 id="chart-dataset-preview-title">Превью датасета</h2>
              <button type="button" className="modal-close" onClick={closeChartDatasetPreview} aria-label="Закрыть">×</button>
            </div>
            <div className="modal-body">
              <DataTable data={chartDatasetPreviewDatasetId ? chartDatasetPreviewCache[chartDatasetPreviewDatasetId] : null} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
