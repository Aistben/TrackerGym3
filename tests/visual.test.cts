import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NutritionSummary } from "../src/components/Visual";
const targets = { calories: 2000, protein: 150, fat: 70, carbs: 230, bmr: 1700, tdee: 2400 };
const render = (kcal: number) => renderToStaticMarkup(React.createElement(NutritionSummary, {
  targets, totals: { kcal, protein: 100, fat: 40, carbs: 120 },
}));
test("новая сводка показывает фактические БЖУ и остаток, не меняя расчёты", () => {
  const html = render(1200);
  for (const label of ["Баланс дня", "800", "осталось до нормы", "Белки", "Жиры", "Углеводы", "2000"]) assert.ok(html.includes(label));
  for (const color of ["var(--color-acc2)", "var(--color-warn)", "var(--color-acc)"]) assert.ok(html.includes(color));
});
test("перебор и пустой дневник корректно отображаются", () => {
  const html = render(2250);
  assert.ok(html.includes("250"));
  assert.ok(html.includes("сверх нормы"));
  assert.ok(html.includes("text-warn"));
  assert.ok(render(0).includes("осталось до нормы"));
  assert.ok(!render(0).includes("NaN"));
});
