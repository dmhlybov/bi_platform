import { compileExpression } from "./chartFunctions.js";

// Кэш скомпилированных выражений: строка выражения → функция
const _compiledCache = new Map();

function cachedCompile(expr) {
  if (_compiledCache.has(expr)) return _compiledCache.get(expr);
  let fn;
  try { fn = compileExpression(expr); }
  catch { fn = () => null; }
  _compiledCache.set(expr, fn);
  return fn;
}

export function applyComputedFields(rows, computedFields) {
  if (!computedFields?.length) return rows;
  let current = rows;
  for (const f of computedFields) {
    if (!f.name) continue;
    const fn = cachedCompile(f.expression);
    const mode = f.mode ?? "column";
    const prev = current;
    current = current.map(row => {
      const extended = { ...row };
      try { extended[f.name] = fn(extended, mode === "column" ? prev : null); }
      catch { extended[f.name] = null; }
      return extended;
    });
  }
  return current;
}

function matchesFilter(row, f) {
  const v = row[f.field];
  switch (f.op) {
    case "eq":   return String(v ?? "") === String(f.value ?? "");
    case "neq":  return String(v ?? "") !== String(f.value ?? "");
    case "contains":     return String(v ?? "").toLowerCase().includes(String(f.value ?? "").toLowerCase());
    case "not_contains": return !String(v ?? "").toLowerCase().includes(String(f.value ?? "").toLowerCase());
    case "in":     return Array.isArray(f.value) && f.value.map(String).includes(String(v ?? ""));
    case "not_in": return Array.isArray(f.value) && !f.value.map(String).includes(String(v ?? ""));
    case "is_null":     return v == null || v === "";
    case "is_not_null": return v != null && v !== "";
    case "gt":  return Number(v) > Number(f.value);
    case "lt":  return Number(v) < Number(f.value);
    case "gte": return Number(v) >= Number(f.value);
    case "lte": return Number(v) <= Number(f.value);
    case "between": {
      const [lo, hi] = Array.isArray(f.value) ? f.value : [f.value, f.value];
      return Number(v) >= Number(lo) && Number(v) <= Number(hi);
    }
    case "date_between": {
      const [lo, hi] = Array.isArray(f.value) ? f.value : [f.value, f.value];
      const d = new Date(v).getTime();
      return !isNaN(d) && d >= new Date(lo).getTime() && d <= new Date(hi).getTime();
    }
    case "date_last_n_days": {
      const d = new Date(v).getTime();
      const cutoff = Date.now() - Number(f.value) * 86400000;
      return !isNaN(d) && d >= cutoff;
    }
    case "date_current_month": {
      const d = new Date(v);
      const now = new Date();
      return !isNaN(d) && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }
    case "date_current_year": {
      const d = new Date(v);
      return !isNaN(d) && d.getFullYear() === new Date().getFullYear();
    }
    case "bool_eq": return Boolean(v) === Boolean(f.value);
    default: return true;
  }
}

export function applyChartFilters(rows, filters) {
  if (!filters?.length) return rows;
  return rows.filter(row => filters.every(f => matchesFilter(row, f)));
}

export function applyChartSorting(rows, sorting) {
  if (!sorting?.length) return rows;
  return [...rows].sort((a, b) => {
    for (const rule of sorting) {
      const va = a[rule.field];
      const vb = b[rule.field];
      let cmp = 0;
      if (rule.date_calendar) {
        const da = new Date(va).getTime();
        const db = new Date(vb).getTime();
        cmp = (isNaN(da) ? 0 : da) - (isNaN(db) ? 0 : db);
      } else if (typeof va === "number" && typeof vb === "number") {
        cmp = va - vb;
      } else {
        cmp = String(va ?? "").localeCompare(String(vb ?? ""), undefined, { numeric: true });
      }
      if (cmp !== 0) return rule.direction === "desc" ? -cmp : cmp;
    }
    return 0;
  });
}
