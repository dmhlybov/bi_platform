import { describe, it, expect } from "vitest";
import { applyChartSorting, applyChartFilters, applyComputedFields } from "../chartPipeline.js";

describe("applyChartSorting", () => {
  const rows = [
    { region: "Москва", sales: 300 },
    { region: "СПб", sales: 100 },
    { region: "Казань", sales: 200 },
  ];

  it("returns rows unchanged when no sorting rules", () => {
    expect(applyChartSorting(rows, [])).toEqual(rows);
    expect(applyChartSorting(rows, null)).toEqual(rows);
  });

  it("sorts by string field asc", () => {
    const result = applyChartSorting(rows, [{ field: "region", direction: "asc" }]);
    expect(result.map(r => r.region)).toEqual(["Казань", "Москва", "СПб"]);
  });

  it("sorts by number field desc", () => {
    const result = applyChartSorting(rows, [{ field: "sales", direction: "desc" }]);
    expect(result.map(r => r.sales)).toEqual([300, 200, 100]);
  });

  it("multi-sort: primary desc, secondary asc", () => {
    const r = [
      { cat: "A", sub: "B", val: 10 },
      { cat: "A", sub: "A", val: 20 },
      { cat: "B", sub: "C", val: 5 },
    ];
    const result = applyChartSorting(r, [
      { field: "cat", direction: "asc" },
      { field: "sub", direction: "asc" },
    ]);
    expect(result.map(r => r.sub)).toEqual(["A", "B", "C"]);
  });

  it("date_calendar sorts chronologically", () => {
    const r = [
      { dt: "2024-03-01", val: 1 },
      { dt: "2024-01-15", val: 2 },
      { dt: "2024-02-10", val: 3 },
    ];
    const result = applyChartSorting(r, [{ field: "dt", direction: "asc", date_calendar: true }]);
    expect(result.map(r => r.dt)).toEqual(["2024-01-15", "2024-02-10", "2024-03-01"]);
  });

  it("does not mutate original array", () => {
    const original = [...rows];
    applyChartSorting(rows, [{ field: "sales", direction: "asc" }]);
    expect(rows).toEqual(original);
  });
});

describe("applyChartFilters", () => {
  const rows = [
    { region: "Москва", sales: 300, active: true, dt: "2024-03-15" },
    { region: "СПб", sales: 100, active: false, dt: "2024-01-10" },
    { region: "Казань", sales: 200, active: true, dt: "2024-06-20" },
    { region: "Москва", sales: 50, active: null, dt: null },
  ];

  it("eq filter", () => {
    const result = applyChartFilters(rows, [{ field: "region", op: "eq", value: "Москва" }]);
    expect(result).toHaveLength(2);
  });

  it("in filter", () => {
    const result = applyChartFilters(rows, [{ field: "region", op: "in", value: ["Москва", "Казань"] }]);
    expect(result).toHaveLength(3);
  });

  it("gt filter", () => {
    const result = applyChartFilters(rows, [{ field: "sales", op: "gt", value: 100 }]);
    expect(result.map(r => r.sales)).toEqual([300, 200]);
  });

  it("between filter", () => {
    const result = applyChartFilters(rows, [{ field: "sales", op: "between", value: [100, 250] }]);
    expect(result.map(r => r.sales)).toEqual([100, 200]);
  });

  it("is_null filter", () => {
    const result = applyChartFilters(rows, [{ field: "active", op: "is_null" }]);
    expect(result).toHaveLength(1);
  });

  it("contains filter", () => {
    const result = applyChartFilters(rows, [{ field: "region", op: "contains", value: "ква" }]);
    expect(result).toHaveLength(2);
  });

  it("bool_eq filter", () => {
    const result = applyChartFilters(rows, [{ field: "active", op: "bool_eq", value: true }]);
    expect(result).toHaveLength(2);
  });

  it("date_between filter", () => {
    const result = applyChartFilters(rows, [{ field: "dt", op: "date_between", value: ["2024-01-01", "2024-04-01"] }]);
    expect(result).toHaveLength(2);
  });

  it("multiple filters combined (AND)", () => {
    const result = applyChartFilters(rows, [
      { field: "region", op: "eq", value: "Москва" },
      { field: "sales", op: "gt", value: 100 },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].sales).toBe(300);
  });
});

describe("applyComputedFields", () => {
  const rows = [
    { Revenue: 1000, Cost: 300 },
    { Revenue: 500, Cost: 200 },
  ];

  it("adds computed column to each row", () => {
    const result = applyComputedFields(rows, [{ name: "Profit", expression: "[Revenue] - [Cost]" }]);
    expect(result[0].Profit).toBe(700);
    expect(result[1].Profit).toBe(300);
  });

  it("computed field can reference another computed field", () => {
    const result = applyComputedFields(rows, [
      { name: "Profit", expression: "[Revenue] - [Cost]" },
      { name: "Margin", expression: "[Profit] / [Revenue]" },
    ]);
    expect(result[0].Margin).toBeCloseTo(0.7, 5);
  });

  it("returns null for invalid expression (no throw)", () => {
    const result = applyComputedFields(rows, [{ name: "Bad", expression: "INVALID_FN([Revenue])" }]);
    expect(result[0].Bad).toBeNull();
  });

  it("does not mutate original rows", () => {
    const original = rows.map(r => ({ ...r }));
    applyComputedFields(rows, [{ name: "X", expression: "[Revenue] * 2" }]);
    expect(rows[0]).toEqual(original[0]);
  });
});
