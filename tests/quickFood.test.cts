import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickFood, parseQuickFoodLine, quickFoodCandidates, quickFoodEntry, addQuickFoodEntries } from "../src/lib/quickFood";
import { SEED_PRODUCTS } from "../src/lib/seed";
import { emptyState, normalizeState } from "../src/lib/storage";
import { dayTotals, sumTotals } from "../src/lib/nutrition";
import { APP_VERSION } from "../src/lib/version";
import { version } from "../package.json";
import type { Product } from "../src/lib/types";

test("рис и горох без уточнения — сухие, количество по умолчанию в граммах", () => {
  for (const text of ["рис 100", "горох 400", "гречка 150 г"]) {
    const line = parseQuickFoodLine(text);
    assert.equal(line.preparation, "dry");
    assert.ok(!line.error);
    const candidates = quickFoodCandidates(line, SEED_PRODUCTS);
    assert.ok(candidates.length);
    assert.ok(candidates.every((p) => !/вар|готов/i.test(p.name)));
  }
  assert.equal(parseQuickFoodLine("горох 400").grams, 400);
});

test("вар, варёный, отварной и небольшие опечатки выбирают готовый продукт", () => {
  for (const text of ["горох вар 400", "горох вареный 400", "горох варёный 400", "горох товареный 400", "рис отварной 200", "рис варенный 200"]) {
    const line = parseQuickFoodLine(text);
    assert.equal(line.preparation, "cooked", text);
    const candidates = quickFoodCandidates(line, SEED_PRODUCTS);
    assert.ok(candidates.length, text);
    assert.ok(candidates.every((p) => /вар|готов/i.test(p.name)), text);
  }
});

test("десятичные значения, кг и несколько строк не путаются с жирностью", () => {
  assert.equal(parseQuickFoodLine("рис 0,4 кг").grams, 400);
  assert.equal(parseQuickFoodLine("рис 100,5 г").grams, 100.5);
  const line = parseQuickFoodLine("Творог 5% 150");
  assert.equal(line.grams, 150);
  assert.equal(line.preparation, null);
  assert.ok(quickFoodCandidates(line, SEED_PRODUCTS).some((p) => p.name === "Творог 5%"));
  assert.equal(parseQuickFood("рис 100,5\n\nгорох 400; хлеб 50").length, 3);
});

test("неправильный вес, единицы и конфликт приготовления не добавляются", () => {
  for (const text of ["рис", "рис -100", "рис +100", "рис 0", "рис 0,00001", "рис 10001", "рис 200 мл", "100", "рис сухой вар 100"]) {
    assert.ok(parseQuickFoodLine(text).error, text);
    assert.deepEqual(quickFoodCandidates(parseQuickFoodLine(text), SEED_PRODUCTS), []);
  }
});

test("не найденные и частично совпавшие названия не подменяются другой едой", () => {
  assert.deepEqual(quickFoodCandidates(parseQuickFoodLine("рис драконий 100"), SEED_PRODUCTS), []);
  assert.deepEqual(quickFoodCandidates(parseQuickFoodLine("абракадабра 100"), SEED_PRODUCTS), []);
  const dry = quickFoodCandidates(parseQuickFoodLine("горох 400"), SEED_PRODUCTS);
  assert.ok(dry.every((p) => p.name.includes("сухой")));
});

test("два варианта риса сохраняются для явного выбора", () => {
  const list = quickFoodCandidates(parseQuickFoodLine("рис 100"), SEED_PRODUCTS);
  assert.ok(list.length > 1);
  assert.ok(list.some((p) => p.name.includes("белый")));
  assert.ok(list.some((p) => p.name.includes("бурый")));
});

test("готовая гречка находится по привычному названию, зелёный горошек не считается сухим", () => {
  assert.ok(quickFoodCandidates(parseQuickFoodLine("гречка вар 200"), SEED_PRODUCTS).some((p) => p.name.includes("готовая")));
  const pea = SEED_PRODUCTS.find((p) => p.name.includes("Горох колотый (сухой)"))!;
  const green: Product = { ...pea, id: "green", name: "Горох зелёный консервированный" };
  assert.deepEqual(quickFoodCandidates(parseQuickFoodLine("горох 400"), [green]), []);
});

test("подтверждённый список атомарно меняет выбранный приём и дневные БЖУ", () => {
  const peas = SEED_PRODUCTS.find((p) => p.name === "Горох колотый (сухой)")!;
  const boiled = SEED_PRODUCTS.find((p) => p.name === "Горох колотый (варёный)")!;
  const state = { ...emptyState, meals: [
    { id: "one", title: "Обед", time: "13:00", date: "2026-11-14", entries: [] },
    { id: "two", title: "Ужин", time: "19:00", date: "2026-11-14", entries: [] },
  ] };
  const entries = [quickFoodEntry(peas, 400, "a"), quickFoodEntry(boiled, 200, "b")];
  const next = addQuickFoodEntries(state, "one", entries);
  assert.equal(state.meals[0].entries.length, 0);
  assert.equal(next.meals[0].entries.length, 2);
  assert.equal(next.meals[1].entries.length, 0);
  assert.equal(dayTotals(next.meals).kcal, peas.kcal * 4 + boiled.kcal * 2);
  assert.deepEqual(dayTotals(next.meals), sumTotals(entries));
  assert.equal(next.recentProductIds[0], peas.id);
  assert.equal(normalizeState(JSON.parse(JSON.stringify(next))).meals[0].entries.length, 2);
  assert.equal(addQuickFoodEntries(state, "missing", entries), state);
});

test("версия интерфейса совпадает с package.json", () => {
  assert.equal(APP_VERSION, version);
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
});

test("вставленные списки с двоеточиями, тире и маркерами распознаются без потери продукта", () => {
  for (const [text, query, grams] of [
    ["Арахис: 30 г", "арахис", 30],
    ["• Хлеб — 60 г", "хлеб", 60],
    ["3. Соус: 20 г.", "соус", 20],
    ["- Арахис – 30", "арахис", 30],
    ["Хлеб - 60", "хлеб", 60],
  ] as const) {
    const line = parseQuickFoodLine(text);
    assert.ok(!line.error, text);
    assert.equal(line.query, query);
    assert.equal(line.grams, grams);
    assert.ok(quickFoodCandidates(line, SEED_PRODUCTS).length, text);
  }
});

test("ошибка строки не выдаёт пример риса за продукт пользователя и не скрывает неверную строку", () => {
  const rows = parseQuickFood("Арахис:\nАрахис 30\nХлеб 60\nСоус 20");
  assert.equal(rows.length, 4);
  assert.ok(rows[0].error);
  assert.ok(!rows[0].error!.includes("рис"));
  assert.equal(rows[0].text, "Арахис:");
  assert.ok(rows.slice(1).every((row) => !row.error));
  assert.ok(parseQuickFoodLine("Арахис: -30").error);
  assert.ok(parseQuickFoodLine("Хлеб -60").error);
});

test("пустые и визуально пустые строки из буфера не создают блокирующий продукт", () => {
  const expected = parseQuickFood("Арахис 30\nХлеб тостовый 60\nСоус чесночный 20");
  for (const separator of ["\n\n", "\r\n \t\r\n", "\n\u00a0\n", "\n\u200b\u200c\u200d\u2060\ufeff\n", "\u2028\u2028", "\r\r"]) {
    const input = ["Арахис 30", "Хлеб тостовый 60", "Соус чесночный 20"].join(separator);
    const rows = parseQuickFood(input);
    assert.deepEqual(rows, expected, JSON.stringify(separator));
    assert.equal(rows.length, 3);
    assert.ok(rows.every((row) => !row.error));
  }
  assert.deepEqual(parseQuickFood("\n\u200b\u2060\ufeff\r\n"), []);
});

test("заголовки утро/вечер и названия приёмов не становятся ошибочными продуктами", () => {
  for (const heading of ["Утро", "Вечер:", "Днём", "Завтрак", "Второй завтрак", "Обед", "Ужин", "Перекус", "Полдник", "Перед сном", "После тренировки", "**Утро**", "1. Вечер", "Завтрак (08:30)", "Вечер — 19:00"]) {
    const rows = parseQuickFood(`${heading}\nРис 100\nГорох вар 200`);
    assert.equal(rows.length, 2, heading);
    assert.ok(rows.every((row) => !row.error), heading);
    assert.equal(rows[0].preparation, "dry");
    assert.equal(rows[1].preparation, "cooked");
  }
});

test("пустые маркеры и невидимые форматирующие символы между продуктами пропускаются", () => {
  const rows = parseQuickFood("Утро\n\n\t\n•\n-\n——\n*\n\u00ad\n\u200e\u200f\u2063\n\u034f\u115f\ufe0f\n\u2800\n\u3164\nРис 100\nВечер\nГорох 200");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => !row.error));
  assert.equal(parseQuickFood("Утро\n\nВечер\n•\n\u200e").length, 0);
});

test("названия продуктов со словами утро/вечер и ошибки не скрываются как заголовки", () => {
  for (const text of ["Йогурт Доброе утро 150", "Хлеб Вечер 50", "Утро 100", "Рис", "Филе -200", "непонятная строка", "100"]) {
    const rows = parseQuickFood(text);
    assert.equal(rows.length, 1, text);
    assert.equal(rows[0].text, text);
  }
});

test("пустые пункты нумерованного списка, время и комбинированные заголовки не блокируют вставку", () => {
  const rows = parseQuickFood("Пн / Утро\n1.\n2) •\n08:30\nРис 100\n1)Вечер\n— 19:00 —\nГорох 200");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => !row.error));
  assert.ok(parseQuickFood("100")[0].error);
});
