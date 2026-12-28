import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DayView from "../src/components/DayView";
import { emptyState } from "../src/lib/storage";
import type { Meal } from "../src/lib/types";
const meal: Meal = { id: "one", date: "2026-11-14", title: "Обед", time: "13:30", entries: [{ id: "rice", name: "Рис", grams: 200, kcal: 100, protein: 10, fat: 5, carbs: 20 }] };
const render = (meals = [meal], note = "") => renderToStaticMarkup(React.createElement(DayView, {
  state: { ...emptyState, meals, notes: note ? [{ date: meal.date, text: note }] : [] }, setState: () => {}, date: meal.date, setDate: () => {},
  targets: { calories: 2000, protein: 100, fat: 60, carbs: 260, bmr: 1600, tdee: 2000 },
}));

test("дневник оставляет один вход для вставки дня и две нижние кнопки", () => {
  const html = render([meal, { ...meal, id: "two", time: "18:00" }]);
  assert.ok(!html.includes("Ввести питание текстом"));
  assert.ok(!html.includes("Рацион текстом"));
  assert.equal((html.match(/Вставить питание/g) ?? []).length, 1);
  assert.equal((html.match(/Новый приём/g) ?? []).length, 1);
  assert.ok(html.includes('aria-label="Добавить питание"'));
  assert.ok(!html.includes('class="quiet-badge"'));
  assert.ok(!html.includes('class="meal-calories"'));
});

test("время без стрелки доступно для изменения, меню и заметки сохранены", () => {
  const html = render([meal], "Тренировка");
  assert.ok(html.includes('aria-label="Изменить время приёма 13:30"'));
  assert.ok(html.includes('class="meal-time"'));
  assert.ok(!html.includes("⌄"));
  assert.ok(html.includes('class="meal-menu"'));
  assert.ok(html.includes('aria-label="Действия с приёмом 13:30"'));
  assert.ok(html.includes("Заметки дня"));
  assert.ok(html.includes('aria-label="Есть заметка"'));
});

test("итоги приёма включают калории и все БЖУ с прежними цветами", () => {
  const html = render();
  assert.ok(html.includes('<span><strong>200</strong><small>ккал</small></span>'));
  for (const [color, number, label] of [["text-acc2", "20", "Белки"], ["text-warn", "10", "Жиры"], ["text-acc", "40", "Углеводы"]]) {
    assert.ok(html.includes(`class="${color}"><strong>${number} г</strong><small>${label}</small>`));
  }
});

test("нижние действия доступны и без единого приёма пищи", () => {
  const html = render([]);
  assert.ok(html.includes("Вставить питание"));
  assert.ok(html.includes("Новый приём"));
  assert.ok(html.includes("Заметки дня"));
});
