/**
 * Константы и начальные состояния форм.
 */

export const initialState = {
  type: "",
  message: "",
};

export const emptyChartForm = {
  mode: "create",
  chartId: "",
  name: "",
  datasetId: "",
  chartType: "line",
  barOrientation: "vertical",
  tags: [],
};

export const emptyAggregation = {
  groupBy: "",
  metricField: "",
  metricOp: "sum",
  metricAlias: "",
  metrics: [],
};

export const emptyKeyValue = { key: "", value: "" };

export function createDatasetFormState() {
  return {
    mode: "create",
    id: "",
    sourceId: "",
    datasetType: "sql",
    name: "",
    sql: "",
    apiMethod: "GET",
    apiPath: "",
    apiParams: [{ ...emptyKeyValue }],
    apiHeaders: [{ ...emptyKeyValue }],
    apiBody: [{ ...emptyKeyValue }],
    apiBodyMode: "json",
    apiRawJsonBody: "",
    excelSheet: "",
    rowLimit: "",
    columnTypes: {},
    tags: [],
  };
}

export const emptyChartMapping = {
  x: "",
  y: "", // выражение по оси Y: count(tone), sum(msgs) или имя поля — для bar/line
  series: "",
  label: "",
  value: "",
  columns: "",
  group_by: "",
  agg_columns: "", // выражения агрегации для GROUP BY-таблицы: avg([Оценка]), count(*)
  x_trunc: "",    // группировка дат по оси X: day | week | month | quarter | year
  pivot_rows: "",
  pivot_cols: "",
  pivot_value: "", // выражение агрегации для ячеек сводной таблицы: sum([Revenue])
  column_labels: {}, // переименование полей: { "orig_col": "Отображаемое имя" }
};

export const emptyFilterItem = { field: "", op: "eq", value: "", valueTo: "" };

export const emptyChartFilters = { logic: "and", items: [{ ...emptyFilterItem }] };

export const emptyChartConfig = {
  computed_fields: [],
  sorting: [],
  chart_filters: [],
  labels: {
    enabled: false,
    show_value: true,
    show_percent: false,
    format: "number",
    decimal_places: 0,
    prefix: "",
    suffix: "",
    position: "top",
    hide_overlapping: false,
  },
  colors: {
    mode: "default",
    palette: "default",
    manual: {},
    gradient: { min_color: "#E3F2FD", max_color: "#0054FF", min_value: null, max_value: null },
    empty_color: "#CCCCCC",
    conditional: [],
    show_legend: true,
  },
  hierarchy: { fields: [] },
};
