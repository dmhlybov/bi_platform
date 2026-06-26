// Recursive descent parser and evaluator for computed field expressions.
// Syntax: [Field] — field reference; 'text' — string literal; number — numeric literal.
// Aggregate functions (SUM, AVG, MIN, MAX, COUNT) operate over the full rows array
// when a context { rows, aggCache } is supplied by the caller.

// ──── Tokenizer ────────────────────────────────────────────────

const TT = {
  NUM: "NUM", STR: "STR", FIELD: "FIELD", IDENT: "IDENT",
  OP: "OP", LPAREN: "LPAREN", RPAREN: "RPAREN", COMMA: "COMMA",
  NULL: "NULL", TRUE: "TRUE", FALSE: "FALSE", EOF: "EOF",
};

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i])) { i++; continue; }
    if (src[i] === "[") {
      let j = i + 1;
      while (j < src.length && src[j] !== "]") j++;
      tokens.push({ type: TT.FIELD, value: src.slice(i + 1, j) });
      i = j + 1; continue;
    }
    if (src[i] === "'" || src[i] === '"') {
      const q = src[i]; let j = i + 1, s = "";
      while (j < src.length && src[j] !== q) { s += src[j]; j++; }
      tokens.push({ type: TT.STR, value: s }); i = j + 1; continue;
    }
    if (/\d/.test(src[i]) || (src[i] === "." && /\d/.test(src[i + 1] || ""))) {
      let j = i;
      while (j < src.length && /[\d.]/.test(src[j])) j++;
      tokens.push({ type: TT.NUM, value: parseFloat(src.slice(i, j)) }); i = j; continue;
    }
    if (/[a-zA-Zа-яА-ЯёЁ_]/.test(src[i])) {
      let j = i;
      while (j < src.length && /[a-zA-Zа-яА-ЯёЁ_\d]/.test(src[j])) j++;
      const word = src.slice(i, j).toUpperCase();
      if (word === "NULL") tokens.push({ type: TT.NULL });
      else if (word === "TRUE") tokens.push({ type: TT.TRUE });
      else if (word === "FALSE") tokens.push({ type: TT.FALSE });
      else tokens.push({ type: TT.IDENT, value: word });
      i = j; continue;
    }
    if (src.slice(i, i + 2) === ">=") { tokens.push({ type: TT.OP, value: ">=" }); i += 2; continue; }
    if (src.slice(i, i + 2) === "<=") { tokens.push({ type: TT.OP, value: "<=" }); i += 2; continue; }
    if (src.slice(i, i + 2) === "!=") { tokens.push({ type: TT.OP, value: "!=" }); i += 2; continue; }
    if (src.slice(i, i + 2) === "<>") { tokens.push({ type: TT.OP, value: "!=" }); i += 2; continue; }
    if ("+-*/%^><!=".includes(src[i])) { tokens.push({ type: TT.OP, value: src[i] }); i++; continue; }
    if (src[i] === "(") { tokens.push({ type: TT.LPAREN }); i++; continue; }
    if (src[i] === ")") { tokens.push({ type: TT.RPAREN }); i++; continue; }
    if (src[i] === ",") { tokens.push({ type: TT.COMMA }); i++; continue; }
    i++;
  }
  tokens.push({ type: TT.EOF });
  return tokens;
}

// ──── Parser ──────────────────────────────────────────────────

class Parser {
  constructor(tokens) { this.tokens = tokens; this.pos = 0; }
  peek() { return this.tokens[this.pos]; }
  consume() { return this.tokens[this.pos++]; }
  expect(type) { const t = this.consume(); if (t.type !== type) throw new Error(`Expected ${type}, got ${t.type}`); return t; }

  parse() { return this.parseOr(); }

  parseOr() {
    let left = this.parseAnd();
    while (this.peek().type === TT.IDENT && this.peek().value === "OR") {
      this.consume();
      left = { type: "BinOp", op: "OR", left, right: this.parseAnd() };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.peek().type === TT.IDENT && this.peek().value === "AND") {
      this.consume();
      left = { type: "BinOp", op: "AND", left, right: this.parseNot() };
    }
    return left;
  }

  parseNot() {
    if (this.peek().type === TT.IDENT && this.peek().value === "NOT") {
      this.consume();
      return { type: "UnaryOp", op: "NOT", operand: this.parseNot() };
    }
    return this.parseCompare();
  }

  parseCompare() {
    let left = this.parseAddSub();
    const cmpOps = [">", "<", ">=", "<=", "!=", "="];
    if (this.peek().type === TT.OP && cmpOps.includes(this.peek().value)) {
      const op = this.consume().value;
      return { type: "BinOp", op, left, right: this.parseAddSub() };
    }
    if (this.peek().type === TT.IDENT && this.peek().value === "IN") {
      this.consume(); this.expect(TT.LPAREN);
      const values = [this.parseAddSub()];
      while (this.peek().type === TT.COMMA) { this.consume(); values.push(this.parseAddSub()); }
      this.expect(TT.RPAREN);
      return { type: "InOp", left, values };
    }
    if (this.peek().type === TT.IDENT && this.peek().value === "BETWEEN") {
      this.consume();
      const lo = this.parseAddSub();
      if (this.peek().type === TT.IDENT && this.peek().value === "AND") this.consume();
      const hi = this.parseAddSub();
      return { type: "BetweenOp", left, lo, hi };
    }
    return left;
  }

  parseAddSub() {
    let left = this.parseMulDiv();
    while (this.peek().type === TT.OP && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.consume().value;
      left = { type: "BinOp", op, left, right: this.parseMulDiv() };
    }
    return left;
  }

  parseMulDiv() {
    let left = this.parsePower();
    while (this.peek().type === TT.OP && ["*", "/", "%"].includes(this.peek().value)) {
      const op = this.consume().value;
      left = { type: "BinOp", op, left, right: this.parsePower() };
    }
    return left;
  }

  parsePower() {
    let left = this.parseUnary();
    if (this.peek().type === TT.OP && this.peek().value === "^") {
      this.consume();
      return { type: "BinOp", op: "^", left, right: this.parsePower() };
    }
    return left;
  }

  parseUnary() {
    if (this.peek().type === TT.OP && this.peek().value === "-") {
      this.consume();
      return { type: "UnaryOp", op: "-", operand: this.parseUnary() };
    }
    return this.parseCall();
  }

  parseCall() {
    const t = this.peek();
    if (t.type === TT.IDENT && t.value === "CASE") return this.parseCase();
    if (t.type === TT.IDENT) {
      const next = this.tokens[this.pos + 1];
      if (next && next.type === TT.LPAREN) {
        const name = this.consume().value;
        this.expect(TT.LPAREN);
        const args = [];
        if (this.peek().type !== TT.RPAREN) {
          args.push(this.parse());
          while (this.peek().type === TT.COMMA) { this.consume(); args.push(this.parse()); }
        }
        this.expect(TT.RPAREN);
        return { type: "Call", name, args };
      }
    }
    return this.parsePrimary();
  }

  parseCase() {
    this.expect(TT.IDENT); // CASE
    const branches = [];
    while (this.peek().type === TT.IDENT && this.peek().value === "WHEN") {
      this.consume();
      const cond = this.parse();
      if (this.peek().type === TT.IDENT && this.peek().value === "THEN") this.consume();
      const then = this.parse();
      branches.push({ cond, then });
    }
    let elseVal = null;
    if (this.peek().type === TT.IDENT && this.peek().value === "ELSE") {
      this.consume(); elseVal = this.parse();
    }
    if (this.peek().type === TT.IDENT && this.peek().value === "END") this.consume();
    return { type: "Case", branches, elseVal };
  }

  parsePrimary() {
    const t = this.consume();
    if (t.type === TT.NUM) return { type: "Literal", value: t.value };
    if (t.type === TT.STR) return { type: "Literal", value: t.value };
    if (t.type === TT.NULL) return { type: "Literal", value: null };
    if (t.type === TT.TRUE) return { type: "Literal", value: true };
    if (t.type === TT.FALSE) return { type: "Literal", value: false };
    if (t.type === TT.FIELD) return { type: "Field", name: t.value };
    if (t.type === TT.LPAREN) { const node = this.parse(); this.expect(TT.RPAREN); return node; }
    throw new Error(`Unexpected token: ${t.type} "${t.value}"`);
  }
}

// ──── Evaluator ────────────────────────────────────────────────
// ctx = { rows: Row[], aggCache: WeakMap } | null
// When ctx is null, aggregate functions are not available (return null/0).

function evalNode(node, row, ctx) {
  switch (node.type) {
    case "Literal": return node.value;
    case "Field": {
      const v = row[node.name];
      return v === undefined ? null : v;
    }
    case "BinOp": {
      const l = evalNode(node.left, row, ctx);
      const r = () => evalNode(node.right, row, ctx);
      const toN = (v) => {
        if (typeof v === "number") return v;
        if (v == null) return 0;
        const n = Number(v);
        return isNaN(n) ? 0 : n;
      };
      switch (node.op) {
        case "+": {
          const rv = r();
          const nl = toN(l), nr = toN(rv);
          if ((typeof l !== "string" || !isNaN(Number(l))) && (typeof rv !== "string" || !isNaN(Number(rv)))) {
            return nl + nr;
          }
          return String(l ?? "") + String(rv ?? "");
        }
        case "-": return toN(l) - toN(r());
        case "*": return toN(l) * toN(r());
        case "/": { const rv = toN(r()); return rv === 0 ? null : toN(l) / rv; }
        case "%": { const rv = toN(r()); return rv === 0 ? null : toN(l) % rv; }
        case "^": return Math.pow(toN(l), toN(r()));
        case ">":  return l > r();
        case "<":  return l < r();
        case ">=": return l >= r();
        case "<=": return l <= r();
        case "=":  return l == r(); // eslint-disable-line eqeqeq
        case "!=": return l != r(); // eslint-disable-line eqeqeq
        case "AND": return Boolean(l) && Boolean(r());
        case "OR":  return Boolean(l) || Boolean(r());
        default: return null;
      }
    }
    case "UnaryOp": {
      const v = evalNode(node.operand, row, ctx);
      if (node.op === "-") return -(v ?? 0);
      if (node.op === "NOT") return !v;
      return v;
    }
    case "InOp": {
      const l = evalNode(node.left, row, ctx);
      return node.values.some(v => evalNode(v, row, ctx) == l); // eslint-disable-line eqeqeq
    }
    case "BetweenOp": {
      const v = evalNode(node.left, row, ctx);
      return v >= evalNode(node.lo, row, ctx) && v <= evalNode(node.hi, row, ctx);
    }
    case "Case": {
      for (const { cond, then } of node.branches) {
        if (evalNode(cond, row, ctx)) return evalNode(then, row, ctx);
      }
      return node.elseVal != null ? evalNode(node.elseVal, row, ctx) : null;
    }
    case "Call": return callFn(node.name, node.args, row, ctx);
    default: return null;
  }
}

// Returns all values of args[argIdx] across every row in ctx.rows.
// Results are memoised per AST node via ctx.aggCache (WeakMap).
function colValues(argNode, ctx) {
  if (!ctx?.rows) return [];
  if (ctx.aggCache.has(argNode)) return ctx.aggCache.get(argNode);
  // Evaluate without ctx to prevent nested column aggregates
  const vals = ctx.rows.map(r => { try { return evalNode(argNode, r, null); } catch { return null; } });
  ctx.aggCache.set(argNode, vals);
  return vals;
}

function colNums(argNode, ctx) {
  return colValues(argNode, ctx).map(v => {
    if (typeof v === "number") return v;
    if (v == null) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  }).filter(v => v !== null);
}

function colNonNull(argNode, ctx) {
  return colValues(argNode, ctx).filter(v => v != null);
}

function callFn(name, args, row, ctx) {
  const a = (i) => evalNode(args[i], row, ctx);
  const s = (i) => String(a(i) ?? "");
  const n = (i) => {
    const v = a(i);
    if (typeof v === "number") return v;
    if (v == null) return 0;
    const num = Number(v);
    return isNaN(num) ? 0 : num;
  };
  switch (name) {
    // Math — basic
    case "ABS": return Math.abs(n(0));
    case "CEILING": case "CEIL": return Math.ceil(n(0));
    case "FLOOR": return Math.floor(n(0));
    case "ROUND": return args.length > 1 ? parseFloat(n(0).toFixed(Math.max(0, n(1)))) : Math.round(n(0));
    case "TRUNC": return Math.trunc(n(0));
    case "SQRT": return Math.sqrt(n(0));
    case "CBRT": return Math.cbrt(n(0));
    case "POWER": case "POW": return Math.pow(n(0), n(1));
    case "SIGN": return Math.sign(n(0));
    case "MOD": { const d = n(1); return d === 0 ? null : n(0) % d; }
    case "GCD": {
      let a_ = Math.abs(Math.round(n(0))), b_ = Math.abs(Math.round(n(1)));
      while (b_) { const t = b_; b_ = a_ % b_; a_ = t; }
      return a_;
    }
    case "LCM": {
      let a_ = Math.abs(Math.round(n(0))), b_ = Math.abs(Math.round(n(1)));
      if (!a_ || !b_) return 0;
      let ga = a_, gb = b_;
      while (gb) { const t = gb; gb = ga % gb; ga = t; }
      return (a_ / ga) * b_;
    }
    case "CLAMP": { const lo = n(1), hi = n(2); return Math.min(Math.max(n(0), lo), hi); }
    case "GREATEST": return Math.max(...args.map((_, i) => n(i)));
    case "LEAST": return Math.min(...args.map((_, i) => n(i)));
    // Math — exponential / logarithmic
    case "EXP": return Math.exp(n(0));
    case "LN": return Math.log(n(0));
    case "LOG": return args.length > 1 ? Math.log(n(0)) / Math.log(n(1)) : Math.log(n(0));
    case "LOG2": return Math.log2(n(0));
    case "LOG10": return Math.log10(n(0));
    // Math — trigonometry
    case "SIN": return Math.sin(n(0));
    case "COS": return Math.cos(n(0));
    case "TAN": return Math.tan(n(0));
    case "ASIN": return Math.asin(n(0));
    case "ACOS": return Math.acos(n(0));
    case "ATAN": return Math.atan(n(0));
    case "ATAN2": return Math.atan2(n(0), n(1));
    case "SINH": return Math.sinh(n(0));
    case "COSH": return Math.cosh(n(0));
    case "TANH": return Math.tanh(n(0));
    case "HYPOT": return Math.hypot(n(0), n(1));
    // Math — constants / misc
    case "PI": return Math.PI;
    case "E": return Math.E;
    case "DEGREES": return n(0) * (180 / Math.PI);
    case "RADIANS": return n(0) * (Math.PI / 180);
    case "DIV": return Math.trunc(n(0) / n(1));
    case "RAND": return Math.random();
    case "ZN": { const v = a(0); return v == null ? 0 : v; }
    case "NULLIF": { const v = a(0); return v == a(1) ? null : v; } // eslint-disable-line eqeqeq
    // String
    case "UPPER": return s(0).toUpperCase();
    case "LOWER": return s(0).toLowerCase();
    case "LEN": return s(0).length;
    case "LEFT": return s(0).slice(0, n(1));
    case "RIGHT": return s(0).slice(-n(1));
    case "MID": case "SUBSTR": return s(0).slice(n(1) - 1, n(1) - 1 + n(2));
    case "TRIM": return s(0).trim();
    case "LTRIM": return s(0).trimStart();
    case "RTRIM": return s(0).trimEnd();
    case "CONCAT": return args.map((_, i) => s(i)).join("");
    case "REPLACE": return s(0).split(s(1)).join(s(2));
    case "FIND": { const idx = s(0).indexOf(s(1)); return idx === -1 ? 0 : idx + 1; }
    case "CONTAINS": return s(0).includes(s(1));
    case "STARTSWITH": return s(0).startsWith(s(1));
    case "ENDSWITH": return s(0).endsWith(s(1));
    case "SPACE": return " ".repeat(n(0));
    case "SPLIT": { const parts = s(0).split(s(1)); const idx = n(2); return idx >= 1 && idx <= parts.length ? parts[idx - 1] : null; }
    // Date
    case "TODAY": return new Date().toISOString().slice(0, 10);
    case "NOW": return new Date().toISOString();
    case "YEAR": return new Date(a(0)).getFullYear();
    case "MONTH": return new Date(a(0)).getMonth() + 1;
    case "DAY": return new Date(a(0)).getDate();
    case "HOUR": return new Date(a(0)).getHours();
    case "MINUTE": return new Date(a(0)).getMinutes();
    case "SECOND": return new Date(a(0)).getSeconds();
    case "QUARTER": return Math.ceil((new Date(a(0)).getMonth() + 1) / 3);
    case "WEEK": {
      const d = new Date(a(0));
      const start = new Date(d.getFullYear(), 0, 1);
      return Math.ceil(((d - start) / 86400000 + start.getDay() + 1) / 7);
    }
    case "DAYOFWEEK": return new Date(a(0)).getDay() + 1;
    case "DATE": return new Date(a(0)).toISOString().slice(0, 10);
    case "DATEADD": {
      const d = new Date(a(0)); const cnt = n(1); const unit = s(2).toUpperCase();
      if (unit === "DAY" || unit === "DD") d.setDate(d.getDate() + cnt);
      else if (unit === "MONTH" || unit === "MM") d.setMonth(d.getMonth() + cnt);
      else if (unit === "YEAR" || unit === "YYYY") d.setFullYear(d.getFullYear() + cnt);
      return d.toISOString().slice(0, 10);
    }
    case "DATEPART": {
      const unit = s(0).toUpperCase(); const d = new Date(a(1));
      if (unit === "YEAR") return d.getFullYear();
      if (unit === "MONTH") return d.getMonth() + 1;
      if (unit === "DAY") return d.getDate();
      if (unit === "HOUR") return d.getHours();
      if (unit === "QUARTER") return Math.ceil((d.getMonth() + 1) / 3);
      return null;
    }
    case "DATETRUNC": {
      const unit = s(0).toUpperCase(); const d = new Date(a(1));
      if (unit === "YEAR") return new Date(d.getFullYear(), 0, 1).toISOString().slice(0, 10);
      if (unit === "MONTH") return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
      return d.toISOString().slice(0, 10);
    }
    // Logic
    case "IF": return a(0) ? a(1) : (args.length > 2 ? a(2) : null);
    case "ISNULL": return a(0) == null;
    case "IFNULL": return a(0) != null ? a(0) : a(1);
    case "ICONTAINS": return s(0).toLowerCase().includes(s(1).toLowerCase());
    case "IENDSWITH": return s(0).toLowerCase().endsWith(s(1).toLowerCase());
    case "ISTARTSWITH": return s(0).toLowerCase().startsWith(s(1).toLowerCase());
    // Type conversion
    case "INT": return parseInt(a(0));
    case "FLOAT": return parseFloat(a(0));
    case "STR": return String(a(0) ?? "");
    case "BOOL": return Boolean(a(0));
    // Conditional aggregates:
    // column mode (ctx provided) — aggregate over all rows matching the condition;
    // row mode (ctx null)        — return per-row value for use with Y-axis aggregation.
    case "SUM_IF": {
      if (ctx?.rows) {
        const vals = colValues(args[0], ctx);
        const conds = colValues(args[1], ctx);
        return vals.reduce((acc, v, i) => {
          if (!conds[i]) return acc;
          const num = Number(v ?? 0);
          return acc + (isNaN(num) ? 0 : num);
        }, 0);
      }
      return a(1) ? n(0) : 0;
    }
    case "COUNT_IF": {
      if (ctx?.rows) return colValues(args[0], ctx).filter(Boolean).length;
      return a(0) ? 1 : 0;
    }
    case "AVG_IF": {
      if (ctx?.rows) {
        const vals = colValues(args[0], ctx);
        const conds = colValues(args[1], ctx);
        const filtered = vals.filter((_, i) => conds[i]).map(v => Number(v ?? 0)).filter(v => !isNaN(v));
        return filtered.length ? filtered.reduce((a, b) => a + b, 0) / filtered.length : null;
      }
      return a(1) ? n(0) : null;
    }
    case "MIN_IF": {
      if (ctx?.rows) {
        const vals = colValues(args[0], ctx);
        const conds = colValues(args[1], ctx);
        const filtered = vals.filter((v, i) => conds[i] && v != null);
        return filtered.length ? filtered.reduce((a, b) => (b < a ? b : a)) : null;
      }
      return a(1) ? a(0) : null;
    }
    case "MAX_IF": {
      if (ctx?.rows) {
        const vals = colValues(args[0], ctx);
        const conds = colValues(args[1], ctx);
        const filtered = vals.filter((v, i) => conds[i] && v != null);
        return filtered.length ? filtered.reduce((a, b) => (b > a ? b : a)) : null;
      }
      return a(1) ? a(0) : null;
    }
    // Column aggregates:
    // column mode (ctx provided) — aggregate over all rows;
    // row mode (ctx null)        — return current row value (identity).
    case "SUM": {
      if (!ctx?.rows) return n(0);
      const vals = colNums(args[0], ctx);
      return vals.reduce((acc, v) => acc + v, 0);
    }
    case "AVG": {
      if (!ctx?.rows) return n(0);
      const vals = colNums(args[0], ctx);
      return vals.length ? vals.reduce((acc, v) => acc + v, 0) / vals.length : null;
    }
    case "MIN": {
      if (!ctx?.rows) return a(0);
      const vals = colNonNull(args[0], ctx);
      return vals.length ? vals.reduce((a, b) => (b < a ? b : a)) : null;
    }
    case "MAX": {
      if (!ctx?.rows) return a(0);
      const vals = colNonNull(args[0], ctx);
      return vals.length ? vals.reduce((a, b) => (b > a ? b : a)) : null;
    }
    case "COUNT": {
      if (!ctx?.rows) return a(0) == null ? 0 : 1;
      return colNonNull(args[0], ctx).length;
    }
    default: return null;
  }
}

// ──── Public API ───────────────────────────────────────────────

export function compileExpression(expr) {
  const tokens = tokenize(expr);
  const parser = new Parser(tokens);
  const ast = parser.parse();
  // aggCache persists across all row calls for this compiled expression,
  // so column aggregates are computed once and reused.
  const aggCache = new WeakMap();
  return (row, rows) => {
    const ctx = rows ? { rows, aggCache } : null;
    try { return evalNode(ast, row, ctx); }
    catch { return null; }
  };
}

export function validateExpression(expr) {
  try {
    const p = new Parser(tokenize(expr));
    p.parse();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
