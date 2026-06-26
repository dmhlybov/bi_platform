import { describe, it, expect } from "vitest";
import { compileExpression } from "../chartFunctions.js";

const row = { Revenue: 1000, Cost: 300, Name: "Привет мир", Date: "2024-03-15", Active: true };

describe("arithmetic", () => {
  it("addition", () => expect(compileExpression("[Revenue] + [Cost]")(row)).toBe(1300));
  it("subtraction", () => expect(compileExpression("[Revenue] - [Cost]")(row)).toBe(700));
  it("multiplication", () => expect(compileExpression("[Revenue] * 2")(row)).toBe(2000));
  it("division", () => expect(compileExpression("[Revenue] / [Cost]")(row)).toBeCloseTo(3.333, 2));
  it("power", () => expect(compileExpression("2 ^ 10")(row)).toBe(1024));
  it("modulo", () => expect(compileExpression("[Revenue] % 300")(row)).toBe(100));
  it("parentheses", () => expect(compileExpression("([Revenue] - [Cost]) / [Revenue]")(row)).toBeCloseTo(0.7, 5));
  it("unary minus", () => expect(compileExpression("-[Cost]")(row)).toBe(-300));
});

describe("math functions", () => {
  it("ABS", () => expect(compileExpression("ABS(-5)")(row)).toBe(5));
  it("CEILING", () => expect(compileExpression("CEILING(1.2)")(row)).toBe(2));
  it("FLOOR", () => expect(compileExpression("FLOOR(1.9)")(row)).toBe(1));
  it("ROUND", () => expect(compileExpression("ROUND(1.567, 2)")(row)).toBe(1.57));
  it("SQRT", () => expect(compileExpression("SQRT(16)")(row)).toBe(4));
  it("POWER", () => expect(compileExpression("POWER(2, 8)")(row)).toBe(256));
  it("LN", () => expect(compileExpression("LN(1)")(row)).toBe(0));
  it("LOG10", () => expect(compileExpression("LOG10(100)")(row)).toBe(2));
  it("ZN null", () => expect(compileExpression("ZN(NULL)")({})).toBe(0));
});

describe("string functions", () => {
  it("UPPER", () => expect(compileExpression("UPPER([Name])")(row)).toBe("ПРИВЕТ МИР"));
  it("LOWER", () => expect(compileExpression("LOWER([Name])")(row)).toBe("привет мир"));
  it("LEN", () => expect(compileExpression("LEN([Name])")(row)).toBe(10));
  it("LEFT", () => expect(compileExpression("LEFT([Name], 6)")(row)).toBe("Привет"));
  it("RIGHT", () => expect(compileExpression("RIGHT([Name], 3)")(row)).toBe("мир"));
  it("CONCAT", () => expect(compileExpression("CONCAT('Hello', ' ', 'World')")(row)).toBe("Hello World"));
  it("TRIM", () => expect(compileExpression("TRIM('  hi  ')")({})).toBe("hi"));
  it("REPLACE", () => expect(compileExpression("REPLACE([Name], 'мир', 'world')")(row)).toBe("Привет world"));
  it("CONTAINS", () => expect(compileExpression("CONTAINS([Name], 'Привет')")(row)).toBe(true));
  it("STARTSWITH", () => expect(compileExpression("STARTSWITH([Name], 'Привет')")(row)).toBe(true));
  it("ENDSWITH", () => expect(compileExpression("ENDSWITH([Name], 'мир')")(row)).toBe(true));
});

describe("date functions", () => {
  it("YEAR", () => expect(compileExpression("YEAR([Date])")(row)).toBe(2024));
  it("MONTH", () => expect(compileExpression("MONTH([Date])")(row)).toBe(3));
  it("DAY", () => expect(compileExpression("DAY([Date])")(row)).toBe(15));
  it("TODAY returns number", () => expect(typeof compileExpression("YEAR(TODAY())")({})).toBe("number"));
});

describe("logic", () => {
  it("IF true branch", () => expect(compileExpression("IF([Revenue] > 500, 'high', 'low')")(row)).toBe("high"));
  it("IF false branch", () => expect(compileExpression("IF([Revenue] < 500, 'high', 'low')")(row)).toBe("low"));
  it("ISNULL false", () => expect(compileExpression("ISNULL([Revenue])")(row)).toBe(false));
  it("ISNULL true", () => expect(compileExpression("ISNULL([missing])")(row)).toBe(true));
  it("IFNULL fallback", () => expect(compileExpression("IFNULL([missing], 42)")(row)).toBe(42));
  it("AND", () => expect(compileExpression("[Revenue] > 500 AND [Cost] < 500")(row)).toBe(true));
  it("OR", () => expect(compileExpression("[Revenue] < 500 OR [Cost] < 500")(row)).toBe(true));
  it("NOT", () => expect(compileExpression("NOT([Active])")(row)).toBe(false));
});

describe("type conversion", () => {
  it("INT", () => expect(compileExpression("INT('42')")(row)).toBe(42));
  it("FLOAT", () => expect(compileExpression("FLOAT('3.14')")(row)).toBeCloseTo(3.14));
  it("STR", () => expect(compileExpression("STR([Revenue])")(row)).toBe("1000"));
});

describe("CASE / IN / BETWEEN", () => {
  const row = { score: 85, category: "B" };

  it("CASE WHEN THEN ELSE END", () => {
    const fn = compileExpression("CASE WHEN [score] >= 90 THEN 'A' WHEN [score] >= 80 THEN 'B' ELSE 'C' END");
    expect(fn(row)).toBe("B");
  });

  it("CASE ELSE branch", () => {
    const fn = compileExpression("CASE WHEN [score] >= 90 THEN 'A' ELSE 'other' END");
    expect(fn({ score: 50 })).toBe("other");
  });

  it("IN operator", () => {
    const fn = compileExpression("[category] IN ('A', 'B', 'C')");
    expect(fn(row)).toBe(true);
    expect(fn({ category: "D" })).toBe(false);
  });

  it("BETWEEN operator", () => {
    const fn = compileExpression("[score] BETWEEN 80 AND 90");
    expect(fn(row)).toBe(true);
    expect(fn({ score: 70 })).toBe(false);
  });

  it("NULL literal", () => {
    const fn = compileExpression("ISNULL(NULL)");
    expect(fn({})).toBe(true);
  });
});
