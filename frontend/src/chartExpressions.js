/**
 * Парсинг выражений для осей графика: count(поле), countd(поле), sum(поле), avg(поле), min(поле), max(поле).
 * countd — количество уникальных значений.
 * Несколько выражений через запятую: "count(tone), sum(msgs)".
 * Фильтр по значениям: sum(tone) = ["негативная","положительная"] — учитывать только строки, где поле в списке.
 */

// Field name: any chars except ) - supports Unicode (Russian "Оценка"), spaces, etc.
const EXPR_RE = /^\s*(count|countd|sum|avg|min|max)\s*\(\s*([^)]+?)\s*\)\s*(?:=\s*\[([\s\S]*)\])?\s*$/i;

function parseValueFilter(str) {
  if (str == null || String(str).trim() === "") return null;
  const s = String(str).trim();
  const values = [];
  const parts = s.split(/\s*,\s*/);
  for (const p of parts) {
    const v = p.replace(/^["'\s]+|["'\s]+$/g, "").trim();
    if (v !== "") values.push(v);
  }
  return values.length ? values : null;
}

/**
 * Парсит одну подстроку выражения, например "count(tone)" или "sum(tone) = [\"негативная\",\"положительная\"]".
 * @param {string} part - одна часть выражения
 * @returns {{ op: string, field: string, as: string, value_filter?: string[] } | null}
 */
export function parseOneExpression(part) {
  const trimmed = (part || "").trim();
  if (!trimmed) return null;
  const m = trimmed.match(EXPR_RE);
  if (!m) return null;
  const op = m[1].toLowerCase();
  const rawField = (m[2] || "").trim() || "*";
  // поддержка синтаксиса [FieldName] — снимаем скобки
  const field = rawField === "*" ? "*" : rawField.replace(/^\[(.+)\]$/, "$1");
  const asName = field === "*" ? op : `${op}_${field}`.replace(/\s+/g, "_");
  const valueFilter = parseValueFilter(m[3]);
  const out = {
    op,
    field: field === "*" ? "*" : field,
    as: asName,
  };
  if (valueFilter && valueFilter.length) out.value_filter = valueFilter;
  return out;
}

/** Разбивает строку по запятым снаружи квадратных скобок (чтобы не резать внутри = [...]). */
function splitByCommaOutsideBrackets(str) {
  const parts = [];
  let current = "";
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += c;
  }
  parts.push(current);
  return parts;
}

/**
 * Парсит строку выражений по оси Y, например "count(tone), sum(msgs)" или "count(tone) = [\"a\",\"b\"]".
 * @param {string} exprStr - строка выражений
 * @returns {{ metrics: Array<{field: string, op: string, as: string, value_filter?: string[]}>, aliases: string[] }}
 */
/**
 * Проверяет, что строка — простое имя поля (для сырых данных без агрегации).
 * Не содержит скобок, запятых; допустимы буквы, цифры, подчёркивание, пробелы внутри.
 */
function isPlainFieldName(str) {
  const s = (str || "").trim();
  return s.length > 0 && !/[(),]/.test(s);
}

export function parseYExpression(exprStr) {
  const metrics = [];
  const aliases = [];
  const raw = (exprStr || "").trim();
  if (!raw) return { metrics, aliases };

  const parts = splitByCommaOutsideBrackets(raw).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const one = parseOneExpression(part);
    if (one) {
      const m = { field: one.field, op: one.op, as: one.as };
      if (one.value_filter) m.value_filter = one.value_filter;
      metrics.push(m);
      aliases.push(one.as);
    } else if (parts.length === 1 && isPlainFieldName(part)) {
      metrics.push({ field: part, op: "raw", as: part });
      aliases.push(part);
      break;
    }
  }
  return { metrics, aliases };
}

/**
 * Собирает строку выражения из метрик (для отображения при редактировании).
 * @param {Array<{field?: string, op?: string, as?: string, value_filter?: string[]}>} metrics
 * @param {string} [yAliases] - mapping.y, например "count_tone, sum_msgs"
 * @returns {string} например "count(tone), sum(msgs)" или "count(tone) = [\"a\",\"b\"]"
 */
export function metricsToYExpression(metrics) {
  if (!Array.isArray(metrics) || !metrics.length) return "";
  const parts = metrics.map((m) => {
    const op = (m.op || "sum").toLowerCase();
    const field = m.field === "*" || !m.field ? "*" : m.field;
    let expr =
      op === "count" && (field === "*" || !field)
        ? "count(*)"
        : op === "countd" && (field === "*" || !field)
        ? "countd(*)"
        : `${op}(${field})`;
    const vf = m.value_filter;
    if (Array.isArray(vf) && vf.length) {
      const quoted = vf.map((v) => `"${String(v).replace(/"/g, '\\"')}"`);
      expr += ` = [${quoted.join(",")}]`;
    }
    return expr;
  });
  return parts.join(", ");
}

/**
 * Проверяет, что строка — валидное выражение (хотя бы одна часть распознана).
 * @param {string} exprStr
 * @returns {boolean}
 */
export function isValidYExpression(exprStr) {
  const { metrics } = parseYExpression(exprStr);
  return metrics.length > 0;
}
