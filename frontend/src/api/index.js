/**
 * Обращения к бэкенду и вспомогательные функции для API.
 */

export const API_BASE = "/api";

export function getStoredToken() {
  return sessionStorage.getItem("bi_token") || "";
}

export function setStoredToken(token) {
  if (token) {
    sessionStorage.setItem("bi_token", token);
  } else {
    sessionStorage.removeItem("bi_token");
  }
}

/**
 * Возвращает время истечения JWT в миллисекундах (Unix ms) или null.
 * Не верифицирует подпись — только для UI-таймера.
 */
export function getTokenExp(token) {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function getPublicToken() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (parts[0] === "public" && parts[1]) {
    return parts[1];
  }
  return "";
}

export function getBitrixCallbackParams() {
  const url = new URL(window.location.href);
  const path = url.pathname.replace(/\/+$/, "");
  if (path !== "/bitrix-callback") {
    return null;
  }
  return {
    code: url.searchParams.get("code") || "",
    error: url.searchParams.get("error") || "",
    errorDescription: url.searchParams.get("error_description") || "",
  };
}

export async function apiFetch(path, { token, method = "GET", body, headers } = {}) {
  const init = {
    method,
    headers: {
      ...(headers || {}),
    },
  };

  if (token) {
    init.headers.Authorization = `Bearer ${token}`;
  }

  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || response.statusText);
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

export function formatError(error) {
  if (!error) return "";
  if (typeof error === "string") {
    try {
      const o = JSON.parse(error);
      if (o && typeof o.detail === "string") return o.detail;
      if (o && Array.isArray(o.detail)) return o.detail.map((d) => (d.msg != null ? d.msg : typeof d === "string" ? d : JSON.stringify(d))).join("; ");
    } catch (_) {}
    return error;
  }
  if (error.message) {
    try {
      const o = JSON.parse(error.message);
      if (o && typeof o.detail === "string") return o.detail;
      if (o && Array.isArray(o.detail)) return o.detail.map((d) => (d.msg != null ? d.msg : typeof d === "string" ? d : JSON.stringify(d))).join("; ");
    } catch (_) {}
    return error.message;
  }
  return "Request failed";
}

const emptyKeyValue = { key: "", value: "" };

export function parseJson(value, fallback) {
  if (!value) {
    return fallback;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error("Invalid JSON");
  }
}

export function parseJsonSafe(value, fallback) {
  if (!value) {
    return fallback;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    return fallback;
  }
}

export function toJsonText(value, fallback = "{}") {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch (error) {
    return fallback;
  }
}

export function normalizeKeyValues(items) {
  if (!Array.isArray(items)) {
    return {};
  }
  return items.reduce((acc, item) => {
    const key = (item.key || "").trim();
    if (!key) {
      return acc;
    }
    acc[key] = item.value ?? "";
    return acc;
  }, {});
}

export function keyValuesFromObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{ ...emptyKeyValue }];
  }
  const entries = Object.entries(value).map(([key, val]) => ({
    key,
    value: val === null || val === undefined ? "" : String(val),
  }));
  return entries.length ? entries : [{ ...emptyKeyValue }];
}

export function toFilterItem(filter) {
  const op = filter?.op ? String(filter.op) : "eq";
  if (op === "between" && Array.isArray(filter?.value)) {
    return {
      field: filter.field ?? "",
      op,
      value: filter.value[0] ?? "",
      valueTo: filter.value[1] ?? "",
    };
  }
  if ((op === "in" || op === "not_in" || op === "notin") && Array.isArray(filter?.value)) {
    return {
      field: filter.field ?? "",
      op,
      value: filter.value.join(", "),
      valueTo: "",
    };
  }
  return {
    field: filter?.field ?? "",
    op,
    value: filter?.value ?? "",
    valueTo: "",
  };
}

export function normalizeFilters(definition, emptyChartFilters) {
  if (!definition || !Array.isArray(definition.filters)) {
    return { ...emptyChartFilters };
  }
  return {
    logic: definition.logic === "or" ? "or" : "and",
    items: definition.filters.map((item) => toFilterItem(item)),
  };
}

/** Нормализует instance_filters графика на дашборде: filters + label_overrides + color_overrides + sort_order. */
export function normalizeInstanceFilters(definition, emptyChartFilters) {
  const base = normalizeFilters(definition, emptyChartFilters);
  return {
    ...base,
    label_overrides: definition?.label_overrides && typeof definition.label_overrides === "object" ? { ...definition.label_overrides } : {},
    color_overrides: definition?.color_overrides && typeof definition.color_overrides === "object" ? { ...definition.color_overrides } : {},
    sort_order: definition?.sort_order === "desc" ? "desc" : "asc",
  };
}

export function formatFilterValue(value, op) {
  if (op === "between" && Array.isArray(value)) {
    return `${value[0]} .. ${value[1]}`;
  }
  if ((op === "in" || op === "not_in" || op === "notin") && Array.isArray(value)) {
    return value.join(", ");
  }
  if (value === undefined || value === null) {
    return "";
  }
  return String(value);
}

export function formatFilterGroup(definition) {
  if (!definition || !Array.isArray(definition.filters)) {
    return "No filters";
  }
  const parts = definition.filters
    .map((filter) => {
      const field = filter.field || "";
      const op = filter.op || "eq";
      if (op === "is_null" || op === "not_null") {
        return `${field} ${op.replace("_", " ")}`;
      }
      const value = formatFilterValue(filter.value, op);
      return `${field} ${op} ${value}`;
    })
    .filter(Boolean);
  const logic = definition.logic === "or" ? "OR" : "AND";
  return parts.length ? `${logic}: ${parts.join(" | ")}` : "No filters";
}

export async function getDashboardMySettings(dashboardId, token) {
  return apiFetch(`/dashboards/${dashboardId}/my-settings`, { token });
}

export async function patchDashboardMySettings(dashboardId, payload, token) {
  return apiFetch(`/dashboards/${dashboardId}/my-settings`, {
    token,
    method: "PATCH",
    body: payload,
  });
}

export async function fetchTags(token, search = "") {
  const q = search ? `?search=${encodeURIComponent(search)}` : "";
  return apiFetch(`/tags/${q}`, { token });
}

export async function createTag(payload, token) {
  return apiFetch("/tags/", { token, method: "POST", body: payload });
}

export async function updateTag(tagId, payload, token) {
  return apiFetch(`/tags/${tagId}`, { token, method: "PATCH", body: payload });
}

export async function deleteTag(tagId, token) {
  return apiFetch(`/tags/${tagId}`, { token, method: "DELETE" });
}
