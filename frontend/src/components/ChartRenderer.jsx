import { useState } from "react";
import { applyComputedFields, applyChartFilters, applyChartSorting } from "../chartPipeline.js";
import { resolveSegmentColors } from "../chartColors.js";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  ScatterChart,
  Scatter,
  ComposedChart,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ResponsiveContainer,
  FunnelChart,
  Funnel,
  LabelList,
} from "recharts";
import { parseOneExpression, parseYExpression } from "../chartExpressions.js";
import { DataTable } from "./DataTable.jsx";

/** Группирует строки по label и считает значение: по колонке или по выражению sum/count/countd/min/max/avg. */
function buildPieFunnelData(rows, getLabel, valueStr) {
  const valueExpr = parseOneExpression((valueStr || "").trim());
  const valueKey = valueExpr ? valueExpr.field : (valueStr || "").trim();
  const op = valueExpr?.op?.toLowerCase();

  const byLabel = new Map();
  for (const row of rows) {
    const label = getLabel(row);
    if (!byLabel.has(label)) byLabel.set(label, []);
    byLabel.get(label).push(row);
  }

  const result = [];
  for (const [name, groupRows] of byLabel) {
    let value;
    if (op === "count") {
      value = valueKey === "*" ? groupRows.length : groupRows.filter((r) => r[valueKey] != null && r[valueKey] !== "").length;
    } else if (op === "countd") {
      if (valueKey === "*") {
        value = groupRows.length;
      } else {
        const uniq = new Set();
        groupRows.forEach((r) => {
          const v = r[valueKey];
          if (v != null && v !== "") uniq.add(v);
        });
        value = uniq.size;
      }
    } else if (op === "sum") {
      value = groupRows.reduce((acc, r) => acc + (Number(r[valueKey]) || 0), 0);
      if (value === 0 && groupRows.length > 0) {
        value = groupRows.length;
      }
    } else if (op === "avg") {
      const sum = groupRows.reduce((acc, r) => acc + (Number(r[valueKey]) || 0), 0);
      const n = groupRows.filter((r) => r[valueKey] != null && r[valueKey] !== "").length;
      value = n ? Math.round((sum / n) * 100) / 100 : 0;
    } else if (op === "min") {
      const nums = groupRows.map((r) => Number(r[valueKey])).filter((n) => !Number.isNaN(n));
      value = nums.length ? Math.min(...nums) : 0;
    } else if (op === "max") {
      const nums = groupRows.map((r) => Number(r[valueKey])).filter((n) => !Number.isNaN(n));
      value = nums.length ? Math.max(...nums) : 0;
    } else {
      value = groupRows.reduce((acc, r) => acc + (Number(r[valueKey]) || 0), 0);
    }
    result.push({ name, value });
  }
  return result;
}

/** Вычисляет агрегированное значение для группы строк по дескриптору метрики. */
function computeMetricForGroup(groupRows, m) {
  const op = (m.op || "").toLowerCase();
  const field = m.field;
  if (op === "count") {
    return field === "*"
      ? groupRows.length
      : groupRows.filter((r) => r[field] != null && r[field] !== "").length;
  }
  if (op === "countd") {
    if (field === "*") return groupRows.length;
    const uniq = new Set();
    groupRows.forEach((r) => { const v = r[field]; if (v != null && v !== "") uniq.add(v); });
    return uniq.size;
  }
  if (op === "avg") {
    const sum = groupRows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0);
    const n = groupRows.filter((r) => r[field] != null && r[field] !== "").length;
    return n ? Math.round((sum / n) * 100) / 100 : 0;
  }
  if (op === "min") {
    const nums = groupRows.map((r) => Number(r[field])).filter((n) => !Number.isNaN(n));
    return nums.length ? Math.min(...nums) : 0;
  }
  if (op === "max") {
    const nums = groupRows.map((r) => Number(r[field])).filter((n) => !Number.isNaN(n));
    return nums.length ? Math.max(...nums) : 0;
  }
  // sum / raw / unknown — суммируем (работает и для pre-aggregated данных, где 1 строка на группу)
  return groupRows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0);
}

/** Парсит дату из строки в локальное время (без timezone-сдвига). */
function parseLocalDate(val) {
  const m = String(val).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

/** Обрезает дату до нужного периода. Возвращает строку-ключ. */
function truncateDate(val, trunc) {
  if (!trunc || val == null || val === "") return val;
  if (trunc === "day") return String(val).slice(0, 10);
  const d = parseLocalDate(val);
  if (!d) return val;
  if (trunc === "week") {
    const dow = d.getDay();
    const diff = dow === 0 ? -6 : 1 - dow;
    d.setDate(d.getDate() + diff);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  if (trunc === "month") {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  if (trunc === "quarter") {
    return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  }
  if (trunc === "year") {
    return String(d.getFullYear());
  }
  return val;
}

const MONTHS_RU = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];

/** Форматирует X-значение для отображения на оси. */
function formatXValue(val, trunc) {
  if (val == null) return "";
  const s = String(val);
  if (trunc === "month") {
    const m = s.match(/^(\d{4})-(\d{2})$/);
    if (m) return `${MONTHS_RU[parseInt(m[2]) - 1]} ${m[1]}`;
  }
  if (trunc === "quarter") {
    const m = s.match(/^(\d{4})-Q(\d)$/);
    if (m) return `Q${m[2]} ${m[1]}`;
  }
  if (trunc === "year") return s;
  if (trunc === "week") {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `нед. ${m[3]}.${m[2]}`;
  }
  if (trunc === "day") {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}.${m[2]}`;
  }
  return formatDateValue(s);
}

/** Строит компаратор для сортировки по xKey. */
function makeSortByX(xKey, sortOrder) {
  return (a, b) => {
    const va = a[xKey];
    const vb = b[xKey];
    if (va == null && vb == null) return 0;
    if (va == null) return sortOrder === "asc" ? 1 : -1;
    if (vb == null) return sortOrder === "asc" ? -1 : 1;
    // Поддержка YYYY-MM-DD и YYYY-MM (усечённые даты)
    const dateRe = /^(\d{4})-(\d{2})(-(\d{2}))?/;
    const ma = typeof va === "string" ? va.match(dateRe) : null;
    const mb = typeof vb === "string" ? vb.match(dateRe) : null;
    const da = ma ? new Date(+ma[1], +ma[2] - 1, +(ma[4] || 1)).getTime() : null;
    const db = mb ? new Date(+mb[1], +mb[2] - 1, +(mb[4] || 1)).getTime() : null;
    let cmp = 0;
    if (da != null && db != null) cmp = da - db;
    else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
    return sortOrder === "desc" ? -cmp : cmp;
  };
}

/**
 * Строит данные для line/bar с фронтендной агрегацией.
 * yExprStr — выражение вида "count(tone), sum(msgs)" или имя поля/псевдонима.
 * Поддерживает обратную совместимость: если выражение не парсится — трактует yExprStr
 * как список псевдонимов через запятую (pre-aggregated данные от бэкенда).
 * Возвращает { chartData, seriesValues, yKeys }.
 */
function buildLineBarData(rows, xKey, yExprStr, seriesKey, sortOrder, dateTrunc) {
  const trunc = (val) => dateTrunc ? truncateDate(val, dateTrunc) : val;
  const sortByX = makeSortByX(xKey, sortOrder);
  const { metrics } = parseYExpression((yExprStr || "").trim());

  if (!metrics.length) {
    // Backward compat: yExprStr — список псевдонимов через запятую
    const yKeys = (yExprStr || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!yKeys.length) return { chartData: [], seriesValues: [], yKeys: [] };

    if (yKeys.length > 1) {
      const sortedRows = [...rows].sort(sortByX);
      return {
        chartData: sortedRows.map((row) => {
          const out = { [xKey]: row[xKey] };
          for (const k of yKeys) out[k] = Number(row[k]) || 0;
          return out;
        }),
        seriesValues: yKeys,
        yKeys,
      };
    }

    // Один псевдоним
    const yKey = yKeys[0];
    if (!seriesKey) {
      const sortedRows = [...rows].sort(sortByX);
      return {
        chartData: sortedRows.map((row) => ({ ...row, [yKey]: Number(row[yKey]) || 0 })),
        seriesValues: [],
        yKeys,
      };
    }
    // Серии с одним псевдонимом — пивот
    const byX = new Map();
    const seriesValues = [];
    for (const row of rows) {
      const xVal = trunc(row[xKey]);
      const sVal = String(row[seriesKey] ?? "");
      let rec = byX.get(xVal);
      if (!rec) { rec = { [xKey]: xVal }; byX.set(xVal, rec); }
      if (!seriesValues.includes(sVal)) seriesValues.push(sVal);
      rec[sVal] = (rec[sVal] || 0) + (Number(row[yKey]) || 0);
    }
    seriesValues.sort();
    const chartData = [...byX.values()].map((rec) => {
      const out = { ...rec };
      for (const s of seriesValues) { if (out[s] == null) out[s] = 0; }
      return out;
    }).sort(sortByX);
    return { chartData, seriesValues, yKeys: [] };
  }

  const isRaw = metrics.length === 1 && metrics[0].op === "raw";

  // Один сырой поле без серий — просто сортируем, без группировки
  if (isRaw && !seriesKey) {
    const yKey = metrics[0].field;
    const sortedRows = [...rows].sort(sortByX);
    return {
      chartData: sortedRows.map((row) => ({ ...row, [yKey]: Number(row[yKey]) || 0 })),
      seriesValues: [],
      yKeys: [yKey],
    };
  }

  // Несколько метрик (или с фильтрами значений) — группируем по X
  if (metrics.length > 1 || metrics.some((m) => m.value_filter && m.value_filter.length)) {
    const byX = new Map();
    for (const row of rows) {
      const xVal = trunc(row[xKey]);
      if (!byX.has(xVal)) byX.set(xVal, []);
      byX.get(xVal).push(row);
    }
    const yKeys = metrics.map((m) => m.as);
    const chartData = [...byX.entries()].map(([xVal, groupRows]) => {
      const out = { [xKey]: xVal };
      for (const m of metrics) {
        const filtered = m.value_filter && m.value_filter.length
          ? groupRows.filter((r) => m.value_filter.includes(String(r[m.field] ?? "")))
          : groupRows;
        out[m.as] = computeMetricForGroup(filtered, m);
      }
      return out;
    }).sort(sortByX);
    return { chartData, seriesValues: yKeys, yKeys };
  }

  // Одна агрегированная метрика
  const metric = metrics[0];

  if (seriesKey) {
    const byX = new Map();
    const seriesValues = [];
    for (const row of rows) {
      const xVal = trunc(row[xKey]);
      const sVal = String(row[seriesKey] ?? "");
      if (!byX.has(xVal)) byX.set(xVal, new Map());
      const xMap = byX.get(xVal);
      if (!xMap.has(sVal)) xMap.set(sVal, []);
      xMap.get(sVal).push(row);
      if (!seriesValues.includes(sVal)) seriesValues.push(sVal);
    }
    seriesValues.sort();
    const chartData = [...byX.entries()].map(([xVal, sMap]) => {
      const out = { [xKey]: xVal };
      for (const s of seriesValues) {
        const groupRows = sMap.get(s) || [];
        out[s] = groupRows.length ? computeMetricForGroup(groupRows, metric) : 0;
      }
      return out;
    }).sort(sortByX);
    return { chartData, seriesValues, yKeys: [] };
  }

  // Одна агрегированная метрика, без серий — группируем по X
  const byX = new Map();
  for (const row of rows) {
    const xVal = trunc(row[xKey]);
    if (!byX.has(xVal)) byX.set(xVal, []);
    byX.get(xVal).push(row);
  }
  const yKey = metric.as;
  const chartData = [...byX.entries()].map(([xVal, groupRows]) => ({
    [xKey]: xVal,
    [yKey]: computeMetricForGroup(groupRows, metric),
  })).sort(sortByX);
  return { chartData, seriesValues: [], yKeys: [yKey] };
}

function toMappingString(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => String(x)).join(", ");
  return String(v);
}

function formatLabelValue(value, labelsConfig, total) {
  if (!labelsConfig?.enabled) return null;
  const { show_value = true, show_percent = false, format = "number", prefix = "", suffix = "", decimal_places = 0 } = labelsConfig;
  const parts = [];
  if (show_value) {
    let v = typeof value === "number" ? value : Number(value);
    let str;
    if (!isNaN(v)) {
      if (format === "grouped") str = v.toLocaleString("ru-RU");
      else if (format === "decimal") str = v.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      else if (format === "percent") str = (v * 100).toFixed(decimal_places) + "%";
      else str = Number.isInteger(v) ? String(v) : v.toFixed(decimal_places || 2);
    } else {
      str = String(value ?? "");
    }
    parts.push(prefix + str + suffix);
  }
  if (show_percent && total > 0) {
    const pct = ((Number(value) / total) * 100).toFixed(1) + "%";
    parts.push(pct);
  }
  return parts.join(" / ") || null;
}

function makeLabelContent(labelsConfig) {
  return ({ value, x, y, width, height, viewBox }) => {
    const text = formatLabelValue(value, labelsConfig, 0);
    if (!text) return null;
    const pos = labelsConfig?.position || "top";
    const isHoriz = width != null && Math.abs(width) > Math.abs(height || 0);
    let cx = (x || 0) + (width || 0) / 2;
    let cy;
    if (pos === "inside" || pos === "insideTop") {
      cy = (y || 0) + 14;
    } else if (pos === "insideBottom") {
      cy = (y || 0) + (height || 0) - 4;
    } else if (pos === "center") {
      cy = (y || 0) + (height || 0) / 2 + 4;
    } else {
      // top / default — above bar or dot
      cy = (y || 0) - 4;
    }
    return (
      <text x={cx} y={cy} textAnchor="middle" fontSize={10} fill="var(--color-text-secondary)" style={{ pointerEvents: "none" }}>
        {text}
      </text>
    );
  };
}

/** Форматирует значение даты/времени: оставляет только YYYY-MM-DD без времени. */
function formatDateValue(value) {
  if (value == null) return "";
  const s = String(value);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  return s;
}

export function ChartRenderer({ chart, data, chartHeight = 300 }) {
  const [drillPath, setDrillPath] = useState([]);

  if (!chart || !data) {
    return <div className="empty">No data for chart</div>;
  }

  const config = chart?.config || {};
  const colorsConfig = config.colors || {};
  const showLegend = colorsConfig.show_legend !== false;

  const chartTheme = {
    tick: { fontSize: 10, fill: "var(--color-text-secondary)" },
    gridStroke: "var(--color-border)",
    legendStyle: { fontSize: 10, color: "var(--color-text-secondary)" },
    tooltipStyle: {
      background: "var(--color-surface)",
      border: "1px solid var(--color-border)",
      color: "var(--color-text-primary)",
      fontSize: 12,
    },
  };
  const rawRows = data.rows || [];

  const rows = (() => {
    let r = applyComputedFields(rawRows, config.computed_fields);
    r = applyChartFilters(r, config.chart_filters);
    r = applyChartSorting(r, config.sorting);
    return r;
  })();

  const hierarchy = config.hierarchy?.fields || [];
  const isDrillEnabled = hierarchy.length > 1;

  const currentLevel = drillPath.length;
  const rawMappingForDrill = chart.mapping || {};
  const currentField = hierarchy[currentLevel] || toMappingString(rawMappingForDrill.x) || toMappingString(rawMappingForDrill.label);

  const drilledRows = (() => {
    if (!isDrillEnabled || !drillPath.length) return rows;
    return drillPath.reduce((acc, step) => acc.filter(r => String(r[step.field]) === String(step.value)), rows);
  })();

  const drillDown = (value) => {
    if (!isDrillEnabled || currentLevel >= hierarchy.length - 1) return;
    setDrillPath(prev => [...prev, { field: currentField, value }]);
  };

  const drillUp = (toIndex) => {
    setDrillPath(prev => prev.slice(0, toIndex));
  };

  const breadcrumbs = isDrillEnabled && drillPath.length > 0 ? (
    <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8, flexWrap: "wrap", fontSize: 12 }}>
      <span
        style={{ cursor: "pointer", color: "var(--color-accent)", textDecoration: "underline" }}
        onClick={() => drillUp(0)}
      >
        Все
      </span>
      {drillPath.map((step, i) => (
        <span key={i} style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--color-text-muted)" }}>→</span>
          <span
            style={{ cursor: i < drillPath.length - 1 ? "pointer" : "default", color: i < drillPath.length - 1 ? "var(--color-accent)" : "inherit", textDecoration: i < drillPath.length - 1 ? "underline" : "none" }}
            onClick={() => i < drillPath.length - 1 && drillUp(i + 1)}
          >
            {String(step.value)}
          </span>
        </span>
      ))}
      <button
        type="button"
        style={{ marginLeft: 8, fontSize: 11, padding: "1px 6px", cursor: "pointer", background: "transparent", border: "1px solid var(--color-border)", borderRadius: 4, color: "var(--color-text-secondary)" }}
        onClick={() => drillUp(0)}
      >
        × Сбросить
      </button>
    </div>
  ) : null;

  const rawMapping = chart.mapping || {};
  const mapping = {
    ...rawMapping,
    x: toMappingString(rawMapping.x),
    y: toMappingString(rawMapping.y),
    series: toMappingString(rawMapping.series),
    label: toMappingString(rawMapping.label),
    value: toMappingString(rawMapping.value),
    column_labels: rawMapping.column_labels || {},
  };
  const type = chart.chart_type;

  if (type === "metric") {
    if (!drilledRows[0]) {
      return <div className="empty">Нет данных</div>;
    }
    const labelOverrides = chart.label_overrides || {};
    const colorOverrides = chart.color_overrides || {};
    let displayValue;
    let valueColor;
    const rawFieldName = (mapping.value || "").trim();
    const valueExpr = parseOneExpression(rawFieldName);
    const plainField = !valueExpr && rawFieldName ? rawFieldName : null;
    if (valueExpr) {
      // Проверяем backward compat: бэкенд мог уже агрегировать (pre-aggregated alias в данных)
      const alias = valueExpr.as;
      if (alias in drilledRows[0]) {
        displayValue = drilledRows[0][alias];
      } else {
        displayValue = computeMetricForGroup(drilledRows, valueExpr);
      }
      valueColor = colorOverrides[alias] || undefined;
    } else if (plainField) {
      // "сырое" — берём значение поля из первой строки
      displayValue = plainField in drilledRows[0] ? drilledRows[0][plainField] : null;
      valueColor = colorOverrides[plainField] || undefined;
    } else {
      // Fallback: первая колонка первой строки
      const keys = Object.keys(drilledRows[0]);
      const valueKey = keys[0];
      displayValue = valueKey ? drilledRows[0][valueKey] : null;
      valueColor = (valueKey && colorOverrides[valueKey]) || undefined;
    }
    const numVal = typeof displayValue === "number"
      ? displayValue
      : (typeof displayValue === "string" && /^-?\d+\.?\d*$/.test(String(displayValue || ""))
          ? parseFloat(displayValue)
          : displayValue);
    const formatted = typeof numVal === "number" && !Number.isNaN(numVal)
      ? (Number.isInteger(numVal) ? String(numVal) : numVal.toFixed(2))
      : String(displayValue ?? "—");
    const labelKey = valueExpr?.as || plainField || "";
    const metricLabel = (labelOverrides[labelKey] && String(labelOverrides[labelKey]).trim()) || chart.name || mapping.value || "";
    return (
      <div className="chart-wrapper chart-metric-wrapper">
        <div className="chart-metric-value" style={valueColor ? { color: valueColor } : undefined}>{formatted}</div>
        {metricLabel && <div className="chart-metric-label">{metricLabel}</div>}
      </div>
    );
  }

  if (drilledRows.length === 0) {
    return <div className="empty">No data for chart</div>;
  }

  if (type === "table") {
    const rawColumns = mapping.columns;
    const groupByKey = mapping.group_by || null;

    const parseCols = (v) =>
      Array.isArray(v)
        ? v.map((c) => String(c).trim()).filter(Boolean)
        : String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

    if (groupByKey) {
      // GROUP BY mode
      const plainCols = parseCols(rawColumns).filter((c) => c !== groupByKey);
      const aggExprs = parseCols(mapping.agg_columns);
      const aggParsed = aggExprs.map((expr) => parseOneExpression(expr));
      const aggColNames = aggExprs.map((expr, i) => aggParsed[i]?.as || expr);

      const tableColumns = [groupByKey, ...plainCols, ...aggColNames];

      // group rows by groupByKey
      const groupMap = new Map();
      for (const row of drilledRows) {
        const key = String(row[groupByKey] ?? "");
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(row);
      }

      const tableRows = [];
      for (const [key, groupRows] of groupMap) {
        const row = { [groupByKey]: groupRows[0]?.[groupByKey] ?? key };
        for (const col of plainCols) row[col] = groupRows[0]?.[col];
        for (let i = 0; i < aggExprs.length; i++) {
          const parsed = aggParsed[i];
          row[aggColNames[i]] = parsed ? computeMetricForGroup(groupRows, parsed) : null;
        }
        tableRows.push(row);
      }

      const tableData = { ...data, columns: tableColumns, rows: tableRows };
      return (
        <div className="chart-wrapper chart-table-wrapper">
          {breadcrumbs}
          <DataTable data={tableData} columnLabels={mapping.column_labels} />
        </div>
      );
    }

    // Plain table (no GROUP BY)
    const selectedColumns = parseCols(rawColumns);
    const columns = selectedColumns.length > 0
      ? selectedColumns.filter((col) => drilledRows[0] && col in drilledRows[0])
      : (data.columns || (drilledRows[0] ? Object.keys(drilledRows[0]) : []));
    const tableData = { ...data, columns, rows: drilledRows.map((row) => {
      const out = {};
      for (const col of columns) {
        if (col in row) out[col] = row[col];
      }
      return out;
    }) };
    return (
      <div className="chart-wrapper chart-table-wrapper">
        {breadcrumbs}
        <DataTable data={tableData} columnLabels={mapping.column_labels} />
      </div>
    );
  }

  if (type === "pivot_table" && mapping.pivot_rows && mapping.pivot_cols) {
    const rowKey = mapping.pivot_rows;
    const colKey = mapping.pivot_cols;
    const valueMetric = parseOneExpression((mapping.pivot_value || "").trim());
    const colLabels = mapping.column_labels || {};

    const rowValues = [...new Set(drilledRows.map(r => r[rowKey]))].sort((a, b) =>
      String(a).localeCompare(String(b), undefined, { numeric: true })
    );
    const colValues = [...new Set(drilledRows.map(r => r[colKey]))].sort((a, b) =>
      String(a).localeCompare(String(b), undefined, { numeric: true })
    );

    const pivotRows = rowValues.map(rv => {
      const row = { [rowKey]: rv };
      for (const cv of colValues) {
        const groupRows = drilledRows.filter(r => r[rowKey] === rv && r[colKey] === cv);
        row[String(cv)] = valueMetric && groupRows.length
          ? computeMetricForGroup(groupRows, valueMetric)
          : groupRows.length;
      }
      return row;
    });

    const tableColumns = [rowKey, ...colValues.map(String)];
    const tableData = { ...data, columns: tableColumns, rows: pivotRows };
    return (
      <div className="chart-wrapper chart-table-wrapper">
        {breadcrumbs}
        <DataTable data={tableData} columnLabels={colLabels} />
      </div>
    );
  }

  if ((type === "line" || type === "bar" || type === "horizontal_bar") && mapping.x && mapping.y) {
    const xKey = mapping.x;
    const seriesKey = mapping.series || null;
    const sortOrder = chart.sort_order === "desc" ? "desc" : "asc";
    const dateTrunc = mapping.x_trunc || null;

    const { chartData, seriesValues, yKeys } = buildLineBarData(drilledRows, xKey, mapping.y, seriesKey, sortOrder, dateTrunc);

    const isHorizontalBar = type === "horizontal_bar";
    const ChartComponent = type === "line" ? LineChart : BarChart;
    const SeriesComponent = type === "line" ? Line : Bar;
    const defaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const labelOverrides = chart.label_overrides || {};
    const colorOverrides = chart.color_overrides || {};
    const getSeriesName = (key) => formatDateValue((labelOverrides[key] && String(labelOverrides[key]).trim()) || key.replace(/_/g, " "));
    const getSeriesColor = (key, i) => colorOverrides[key] || defaultColors[i % defaultColors.length];
    const xFmt = (v) => formatXValue(v, dateTrunc);

    const uniqueXValues = [...new Set(chartData.map(d => d[xKey]))];
    const yValues = chartData.map(d => {
      const yKey = yKeys[0];
      return typeof d[yKey] === "number" ? d[yKey] : 0;
    });
    const segColors = resolveSegmentColors(uniqueXValues, yValues, colorsConfig);
    const hasCustomColors = Object.keys(segColors).length > 0;

    const seriesToRender = seriesValues.length > 0 ? seriesValues : yKeys;

    return (
      <div className="chart-wrapper">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight} style={{ overflow: "visible" }}>
          <ChartComponent
            data={chartData}
            margin={{ top: config.labels?.enabled ? 24 : 8, right: 8, bottom: config.labels?.enabled ? 24 : 8, left: 8 }}
            layout={isHorizontalBar ? "vertical" : undefined}
            onClick={!isHorizontalBar && isDrillEnabled && currentLevel < hierarchy.length - 1
              ? (data) => { if (data?.activeLabel) drillDown(data.activeLabel); }
              : undefined
            }
            style={!isHorizontalBar && isDrillEnabled && currentLevel < hierarchy.length - 1 ? { cursor: "pointer" } : undefined}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridStroke} />
            {isHorizontalBar ? (
              <>
                <XAxis type="number" tick={chartTheme.tick} />
                <YAxis type="category" dataKey={xKey} width={70} tick={chartTheme.tick} tickFormatter={xFmt} />
              </>
            ) : (
              <>
                <XAxis dataKey={xKey} tick={chartTheme.tick} tickFormatter={xFmt} />
                <YAxis tick={chartTheme.tick} width={50} />
              </>
            )}
            <Tooltip labelFormatter={xFmt} contentStyle={chartTheme.tooltipStyle} />
            {showLegend && <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" />}
            {seriesToRender.map((key, i) => (
              <SeriesComponent
                key={key}
                type="monotone"
                dataKey={key}
                name={getSeriesName(key)}
                stroke={getSeriesColor(key, i)}
                fill={getSeriesColor(key, i)}
                stackId={type === "bar" || type === "horizontal_bar" ? "stack" : undefined}
              >
                {hasCustomColors && yKeys.length === 1 && chartData.map((entry, index) => (
                  <Cell key={index} fill={segColors[entry[xKey]] || defaultColors[0]} />
                ))}
                {config.labels?.enabled && (
                  <LabelList dataKey={key} content={makeLabelContent(config.labels)} />
                )}
              </SeriesComponent>
            ))}
          </ChartComponent>
        </ResponsiveContainer>
      </div>
    );
  }

  if ((type === "bar_normalized" || type === "horizontal_bar_normalized") && mapping.x && mapping.y) {
    const xKey = mapping.x;
    const seriesKey = mapping.series || null;
    const sortOrder = chart.sort_order === "desc" ? "desc" : "asc";
    const dateTrunc = mapping.x_trunc || null;
    const { chartData, seriesValues, yKeys } = buildLineBarData(drilledRows, xKey, mapping.y, seriesKey, sortOrder, dateTrunc);
    const seriesToRender = seriesValues.length > 0 ? seriesValues : yKeys;
    const isHoriz = type === "horizontal_bar_normalized";
    const defaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const labelOverrides = chart.label_overrides || {};
    const colorOverrides = chart.color_overrides || {};
    const getSeriesName = (key) => (labelOverrides[key] && String(labelOverrides[key]).trim()) || key.replace(/_/g, " ");
    const getSeriesColor = (key, i) => colorOverrides[key] || defaultColors[i % defaultColors.length];
    const xFmt = (v) => formatXValue(v, dateTrunc);
    const pctFmt = (v) => `${(v * 100).toFixed(0)}%`;
    const tooltipPctFmt = (v) => `${(v * 100).toFixed(1)}%`;
    return (
      <div className="chart-wrapper">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight} style={{ overflow: "visible" }}>
          <BarChart
            data={chartData}
            layout={isHoriz ? "vertical" : undefined}
            stackOffset="expand"
            margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridStroke} />
            {isHoriz ? (
              <>
                <XAxis type="number" tickFormatter={pctFmt} tick={chartTheme.tick} />
                <YAxis type="category" dataKey={xKey} width={70} tick={chartTheme.tick} tickFormatter={xFmt} />
              </>
            ) : (
              <>
                <XAxis dataKey={xKey} tick={chartTheme.tick} tickFormatter={xFmt} />
                <YAxis tickFormatter={pctFmt} tick={chartTheme.tick} width={50} />
              </>
            )}
            <Tooltip formatter={tooltipPctFmt} labelFormatter={xFmt} contentStyle={chartTheme.tooltipStyle} />
            {showLegend && <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" />}
            {seriesToRender.map((key, i) => (
              <Bar
                key={key}
                dataKey={key}
                name={getSeriesName(key)}
                fill={getSeriesColor(key, i)}
                stackId="a"
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "funnel" && mapping.label && mapping.value) {
    const labelKeys = (mapping.label || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (labelKeys.length === 0) {
      const single = (mapping.label || "").trim();
      if (single) labelKeys.push(single);
    }
    const valueStr = (mapping.value || "").trim();
    if (labelKeys.length === 0 || !valueStr) {
      return <div className="empty">Укажите поля подписи и значения</div>;
    }
    const getLabel = (row) =>
      labelKeys.length > 1
        ? labelKeys.map((k) => String(row[k] ?? "")).join(" – ")
        : String(row[labelKeys[0]] ?? "");
    const funnelData = buildPieFunnelData(drilledRows, getLabel, valueStr)
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value); // сверху — наибольшее, снизу — наименьшее
    const funnelDefaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const funnelSegColors = resolveSegmentColors(funnelData.map(d => d.name), funnelData.map(d => d.value), colorsConfig);
    const hasFunnelCustomColors = Object.keys(funnelSegColors).length > 0;

    return (
      <div className="chart-wrapper chart-wrapper--funnel">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight}>
          <FunnelChart>
            <Tooltip labelFormatter={formatDateValue} />
            <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" formatter={(v) => formatDateValue(v)} />
            <Funnel dataKey="value" data={funnelData} isAnimationActive>
              <LabelList position="center" fill="#fff" stroke="none" dataKey="name" />
              {funnelData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={hasFunnelCustomColors ? (funnelSegColors[entry.name] || funnelDefaultColors[0]) : funnelDefaultColors[index % funnelDefaultColors.length]} />
              ))}
            </Funnel>
          </FunnelChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "pie" && mapping.label && mapping.value) {
    const labelKeys = (mapping.label || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (labelKeys.length === 0) {
      const single = (mapping.label || "").trim();
      if (single) labelKeys.push(single);
    }
    const valueStr = (mapping.value || "").trim();
    if (labelKeys.length === 0 || !valueStr) {
      return <div className="empty">Укажите поля подписи и значения</div>;
    }
    const getLabel = (row) =>
      labelKeys.length > 1
        ? labelKeys.map((k) => String(row[k] ?? "")).join(" – ")
        : String(row[labelKeys[0]] ?? "");
    const pieData = buildPieFunnelData(drilledRows, getLabel, valueStr);
    const pieDefaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const pieSegColors = resolveSegmentColors(pieData.map(d => d.name), pieData.map(d => d.value), colorsConfig);
    const hasPieCustomColors = Object.keys(pieSegColors).length > 0;
    const legendItemCount = pieData.length;

    return (
      <div className="chart-wrapper chart-wrapper--pie">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight}>
          <PieChart margin={{ top: 8, right: 96, bottom: 8, left: 8 }}>
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius="85%"
              label={legendItemCount <= 8}
              onClick={isDrillEnabled && currentLevel < hierarchy.length - 1
                ? (data) => { if (data?.name) drillDown(data.name); }
                : undefined
              }
            >
              {pieData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={hasPieCustomColors ? (pieSegColors[entry.name] || pieDefaultColors[0]) : pieDefaultColors[index % pieDefaultColors.length]} />
              ))}
            </Pie>
            <Tooltip labelFormatter={formatDateValue} />
            <Legend
              layout="vertical"
              verticalAlign="middle"
              align="right"
              formatter={(v) => formatDateValue(v)}
              wrapperStyle={{
                width: 96,
                right: 0,
                maxHeight: 284,
                overflowY: "auto",
                overflowX: "hidden",
                paddingLeft: 4,
                fontSize: 10,
              }}
              iconSize={8}
              iconType="circle"
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "area" && mapping.x && mapping.y) {
    const xKey = mapping.x;
    const seriesKey = mapping.series || null;
    const sortOrder = chart.sort_order === "desc" ? "desc" : "asc";
    const dateTrunc = mapping.x_trunc || null;
    const { chartData, seriesValues, yKeys } = buildLineBarData(drilledRows, xKey, mapping.y, seriesKey, sortOrder, dateTrunc);
    const seriesToRender = seriesValues.length > 0 ? seriesValues : yKeys;
    const defaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const labelOverrides = chart.label_overrides || {};
    const colorOverrides = chart.color_overrides || {};
    const getSeriesName = (key) => (labelOverrides[key] && String(labelOverrides[key]).trim()) || key.replace(/_/g, " ");
    const getSeriesColor = (key, i) => colorOverrides[key] || defaultColors[i % defaultColors.length];
    const xFmt = (v) => formatXValue(v, dateTrunc);
    return (
      <div className="chart-wrapper">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight} style={{ overflow: "visible" }}>
          <AreaChart data={chartData} margin={{ top: config.labels?.enabled ? 24 : 8, right: 8, bottom: config.labels?.enabled ? 24 : 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridStroke} />
            <XAxis dataKey={xKey} tick={chartTheme.tick} tickFormatter={xFmt} />
            <YAxis tick={chartTheme.tick} width={50} />
            <Tooltip labelFormatter={xFmt} contentStyle={chartTheme.tooltipStyle} />
            <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" />
            {seriesToRender.map((key, i) => (
              <Area
                key={key}
                type="monotone"
                dataKey={key}
                name={getSeriesName(key)}
                stroke={getSeriesColor(key, i)}
                fill={getSeriesColor(key, i)}
                fillOpacity={0.2}
                stackId="stack"
              >
                {config.labels?.enabled && (
                  <LabelList dataKey={key} content={makeLabelContent(config.labels)} />
                )}
              </Area>
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "scatter" && mapping.x && mapping.y) {
    const xKey = mapping.x;
    const yKey = mapping.y.trim();
    const seriesKey = mapping.series || null;
    const defaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const colorOverrides = chart.color_overrides || {};
    const getColor = (key, i) => colorOverrides[key] || defaultColors[i % defaultColors.length];

    let scatterSeries;
    if (seriesKey && drilledRows.some((r) => r[seriesKey] != null)) {
      const byGroup = new Map();
      for (const row of drilledRows) {
        const g = String(row[seriesKey] ?? "");
        if (!byGroup.has(g)) byGroup.set(g, []);
        byGroup.get(g).push(row);
      }
      scatterSeries = [...byGroup.entries()].map(([name, groupRows]) => ({ name, data: groupRows }));
    } else {
      scatterSeries = [{ name: chart.name || "Данные", data: drilledRows }];
    }
    return (
      <div className="chart-wrapper">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight}>
          <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridStroke} />
            <XAxis dataKey={xKey} type="number" name={xKey} tick={chartTheme.tick} />
            <YAxis dataKey={yKey} type="number" name={yKey} tick={chartTheme.tick} width={50} />
            <Tooltip cursor={{ strokeDasharray: "3 3" }} contentStyle={chartTheme.tooltipStyle} />
            <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" />
            {scatterSeries.map(({ name, data }, i) => (
              <Scatter key={name} name={name} data={data} fill={getColor(name, i)} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "wordcloud" && mapping.label && mapping.value) {
    const labelKey = (mapping.label || "").trim();
    const valueStr = (mapping.value || "").trim();
    if (!labelKey || !valueStr) {
      return <div className="empty">Укажите поля подписи и значения</div>;
    }
    const getLabel = (row) => String(row[labelKey] ?? "");
    const words = buildPieFunnelData(drilledRows, getLabel, valueStr)
      .filter((d) => d.name && d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 80);
    if (!words.length) return <div className="empty">Нет данных</div>;
    const maxVal = words[0].value;
    const minVal = words[words.length - 1].value;
    const range = maxVal - minVal || 1;
    const MIN_SIZE = 11;
    const MAX_SIZE = 44;
    const colors = ["#22c55e", "#3b82f6", "#ef4444", "#f59e0b", "#8884d8", "#14b8a6", "#f97316", "#ec4899"];
    return (
      <div className="chart-wrapper chart-wrapper--wordcloud">
        {breadcrumbs}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "6px 10px", padding: "12px", lineHeight: 1.2 }}>
          {words.map(({ name, value }, i) => {
            const size = MIN_SIZE + Math.round(((value - minVal) / range) * (MAX_SIZE - MIN_SIZE));
            return (
              <span
                key={name}
                title={`${name}: ${value}`}
                style={{ fontSize: size, color: colors[i % colors.length], cursor: "default", userSelect: "none" }}
              >
                {name}
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  if (type === "composed" && mapping.x && mapping.y) {
    const xKey = mapping.x;
    const sortOrder = chart.sort_order === "desc" ? "desc" : "asc";
    const dateTrunc = mapping.x_trunc || null;
    const { chartData: barData, seriesValues: barSeries, yKeys: barYKeys } =
      buildLineBarData(drilledRows, xKey, mapping.y, null, sortOrder, dateTrunc);

    // Объединяем линию (series) с данными баров по ключу X
    let composedData = barData;
    let lineKey = null;
    if (mapping.series?.trim()) {
      const { chartData: lineData, yKeys: lineYKeys } = buildLineBarData(drilledRows, xKey, mapping.series.trim(), null, sortOrder, dateTrunc);
      lineKey = lineYKeys[0] || mapping.series.trim();
      const lineByX = new Map(lineData.map((d) => [d[xKey], d]));
      composedData = barData.map((d) => ({ ...d, ...lineByX.get(d[xKey]) }));
    }

    const barKeysToRender = barSeries.length > 0 ? barSeries : barYKeys;
    const defaultColors = ["#22c55e", "#94a3b8", "#ef4444", "#8884d8", "#82ca9d", "#ffc658"];
    const labelOverrides = chart.label_overrides || {};
    const colorOverrides = chart.color_overrides || {};
    const getSeriesName = (key) => (labelOverrides[key] && String(labelOverrides[key]).trim()) || key.replace(/_/g, " ");
    const getSeriesColor = (key, i) => colorOverrides[key] || defaultColors[i % defaultColors.length];
    const xFmt = (v) => formatXValue(v, dateTrunc);
    return (
      <div className="chart-wrapper">
        {breadcrumbs}
        <ResponsiveContainer width="100%" height={chartHeight}>
          <ComposedChart data={composedData} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridStroke} />
            <XAxis dataKey={xKey} tick={chartTheme.tick} tickFormatter={xFmt} />
            <YAxis tick={chartTheme.tick} width={50} />
            <Tooltip labelFormatter={xFmt} contentStyle={chartTheme.tooltipStyle} />
            <Legend wrapperStyle={chartTheme.legendStyle} iconSize={8} iconType="circle" />
            {barKeysToRender.map((key, i) => (
              <Bar key={key} dataKey={key} name={getSeriesName(key)} fill={getSeriesColor(key, i)} stackId="bar">
                {config.labels?.enabled && (
                  <LabelList
                    dataKey={key}
                    position={config.labels?.position || "top"}
                    content={({ value, x, y, width, height }) => {
                      const text = formatLabelValue(value, config.labels, 0);
                      if (!text) return null;
                      return (
                        <text x={(x || 0) + (width || 0) / 2} y={(y || 0) - 4} textAnchor="middle" fontSize={11} fill="var(--color-text-secondary)">
                          {text}
                        </text>
                      );
                    }}
                  />
                )}
              </Bar>
            ))}
            {lineKey && (
              <Line type="monotone" dataKey={lineKey} name={getSeriesName(lineKey)} stroke="#f59e0b" strokeWidth={2} dot={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return <DataTable data={data} />;
}
