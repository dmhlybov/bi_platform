export const PALETTES = {
  default:    ["#0054FF","#00C853","#FF6900","#E91E63","#9C27B0","#00BCD4","#FF9800","#8BC34A"],
  pastel:     ["#AED6F1","#A9DFBF","#FAD7A0","#F1948A","#C39BD3","#76D7C4","#F9E79F","#D5DBDB"],
  vibrant:    ["#1976D2","#388E3C","#F57C00","#D32F2F","#7B1FA2","#0097A7","#FFA000","#558B2F"],
  monochrome: ["#212121","#424242","#616161","#757575","#9E9E9E","#BDBDBD","#E0E0E0","#F5F5F5"],
};

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

function interpolateColor(minHex, maxHex, t) {
  const lo = hexToRgb(minHex);
  const hi = hexToRgb(maxHex);
  const r = Math.round(lo.r + (hi.r - lo.r) * t);
  const g = Math.round(lo.g + (hi.g - lo.g) * t);
  const b = Math.round(lo.b + (hi.b - lo.b) * t);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/**
 * Returns {[segmentName]: hexColor} for all segments.
 * Returns {} when mode === "default" (Recharts uses its own colors).
 */
export function resolveSegmentColors(segments, values, colorsConfig) {
  const { mode, palette = "default", manual = {}, gradient = {}, empty_color = "#CCCCCC", conditional = [] } = colorsConfig || {};

  if (!mode || mode === "default") return {};

  const colors = {};
  const pal = PALETTES[palette] || PALETTES.default;

  if (mode === "conditional") {
    const nums = values.map(v => Number(v)).filter(v => !isNaN(v));
    const avg = nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : 0;
    segments.forEach((seg, i) => {
      if (seg == null || seg === "") { colors[seg] = empty_color; return; }
      const val = Number(values[i]);
      let matched = null;
      for (const rule of conditional) {
        if (rule.type === "above_avg" && val > avg) { matched = rule.color; break; }
        if (rule.type === "below_avg" && val < avg) { matched = rule.color; break; }
        if (rule.type === "eq_avg") {
          const tol = (avg * (rule.tolerance_pct || 0)) / 100;
          if (Math.abs(val - avg) <= tol) { matched = rule.color; break; }
        }
        if (rule.type === "threshold") {
          const v = Number(rule.value);
          if (rule.operator === "lt" && val < v) { matched = rule.color; break; }
          if (rule.operator === "lte" && val <= v) { matched = rule.color; break; }
          if (rule.operator === "gt" && val > v) { matched = rule.color; break; }
          if (rule.operator === "gte" && val >= v) { matched = rule.color; break; }
          if (rule.operator === "between" && val >= Number(rule.min) && val <= Number(rule.max)) { matched = rule.color; break; }
        }
      }
      colors[seg] = matched || pal[i % pal.length];
    });
    return colors;
  }

  if (mode === "gradient" || mode === "measure") {
    const nums = values.map(v => Number(v));
    const minVal = gradient.min_value != null ? Number(gradient.min_value) : Math.min(...nums);
    const maxVal = gradient.max_value != null ? Number(gradient.max_value) : Math.max(...nums);
    const range = maxVal - minVal || 1;
    segments.forEach((seg, i) => {
      if (seg == null || seg === "") { colors[seg] = empty_color; return; }
      const t = Math.max(0, Math.min(1, (nums[i] - minVal) / range));
      colors[seg] = interpolateColor(
        gradient.min_color || "#E3F2FD",
        gradient.max_color || "#0054FF",
        t
      );
    });
    return colors;
  }

  // dimension or manual
  segments.forEach((seg, i) => {
    if (seg == null || seg === "") { colors[seg] = empty_color; return; }
    colors[seg] = manual[seg] || pal[i % pal.length];
  });
  return colors;
}
