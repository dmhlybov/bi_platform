import { describe, it, expect } from "vitest";
import { PALETTES, resolveSegmentColors } from "../chartColors.js";

describe("PALETTES", () => {
  it("default palette has 8 colors", () => {
    expect(PALETTES.default).toHaveLength(8);
    PALETTES.default.forEach(c => expect(c).toMatch(/^#[0-9A-Fa-f]{6}$/));
  });
});

describe("resolveSegmentColors", () => {
  const segments = ["Москва", "СПб", "Казань"];
  const values = [300, 100, 200];

  it("mode default returns empty object", () => {
    const result = resolveSegmentColors(segments, values, { mode: "default" });
    expect(result).toEqual({});
  });

  it("mode dimension assigns palette colors", () => {
    const result = resolveSegmentColors(segments, values, { mode: "dimension", palette: "default", manual: {} });
    expect(Object.keys(result)).toHaveLength(3);
    Object.values(result).forEach(c => expect(typeof c).toBe("string"));
  });

  it("mode manual respects manual map", () => {
    const result = resolveSegmentColors(segments, values, {
      mode: "manual",
      palette: "default",
      manual: { "Москва": "#FF0000" },
    });
    expect(result["Москва"]).toBe("#FF0000");
    expect(result["СПб"]).toBeTruthy();
  });

  it("mode gradient returns colors for numeric values", () => {
    const result = resolveSegmentColors(segments, values, {
      mode: "gradient",
      gradient: { min_color: "#FFFFFF", max_color: "#0000FF", min_value: null, max_value: null },
    });
    expect(Object.keys(result)).toHaveLength(3);
  });

  it("null/empty value gets empty_color", () => {
    const result = resolveSegmentColors(["Москва", null], [300, null], {
      mode: "dimension",
      palette: "default",
      manual: {},
      empty_color: "#CCCCCC",
    });
    expect(result[null]).toBe("#CCCCCC");
  });

  it("mode conditional above_avg colors correctly", () => {
    const result = resolveSegmentColors(segments, values, {
      mode: "conditional",
      conditional: [
        { type: "above_avg", color: "#4CAF50" },
        { type: "below_avg", color: "#F44336" },
      ],
      empty_color: "#CCCCCC",
    });
    // avg = 200, Москва(300) above, СПб(100) below, Казань(200) = avg → no rule → fallback
    expect(result["Москва"]).toBe("#4CAF50");
    expect(result["СПб"]).toBe("#F44336");
  });
});
