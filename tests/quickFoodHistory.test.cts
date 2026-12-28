import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickFood, parseQuickFoodLine, quickFoodCandidates, quickFoodEntry } from "../src/lib/quickFood";
import { quickFoodProductPool, historyFoodCandidates, quickAliasKey, historyDestinations, suggestDestination, applyQuickFoodPlan } from "../src/lib/quickFoodHistory";
import { emptyState, normalizeState } from "../src/lib/storage";
import type { Meal, Product } from "../src/lib/types";
const product = (id: string, name: string): Product => ({ id, name, kcal: 300, protein: 10, fat: 5, carbs: 50, source: "user", createdAt: "2026-01-01" });
const oats = product("oats", "Геркулес хлопья сухие");
const fillet = product("fillet", "Филе куриное сырое");
const soup = product("soup", "Суп гороховый");
const breakfast: Meal = { id: "old-breakfast", date: "2026-01-10", title: "Завтрак", time: "08:15", entries: [quickFoodEntry(oats, 100, "a")] };
const lunch: Meal = { id: "old-lunch", date: "2026-02-12", title: "Обед", time: "13:30", entries: [quickFoodEntry(fillet, 200, "b")] };

test("дни недели и пустые строки игнорируются, продукты не исчезают", () => {
  const lines = parseQuickFood("ПН:\n\n200 филе\nср\n\u200b\nКаша 100\nПт, Сб, Вс\nСоус 20");
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => !l.error));
  assert.equal(lines[0].query, "филе");
  assert.equal(parseQuickFood("пн\nвторник\nсреда\nчетверг\nпятница\nсуббота\nвоскресенье").length, 0);
  assert.equal(parseQuickFood("ср соус 20").length, 1);
});

test("вес до и после продукта равнозначен, дроби и кг сохраняются", () => {
  for (const [first, last] of [["200 филе", "филе 200"], ["200 г филе", "филе 200 г"], ["0,2 кг филе", "филе 0,2 кг"], ["150 Творог 5%", "Творог 5% 150"]]) {
    const a = parseQuickFoodLine(first), b = parseQuickFoodLine(last);
    assert.ok(!a.error, first);
    assert.equal(a.query, b.query); assert.equal(a.grams, b.grams); assert.equal(a.preparation, b.preparation);
  }
  for (const text of ["-200 филе", "0 филе", "10001 филе", "200 мл филе"]) assert.ok(parseQuickFoodLine(text).error || !quickFoodCandidates(parseQuickFoodLine(text), [fillet]).length, text);
});

test("поиск не обрезает варианты до 8 или 50 и поднимает прошлые месяцы", () => {
  const list = Array.from({ length: 85 }, (_, i) => product(`f${i}`, `Филе вариант ${i}`));
  const historical = { ...lunch, entries: [quickFoodEntry(list[84], 200, "x")] };
  const result = historyFoodCandidates(parseQuickFoodLine("филе 200"), list, [historical], [], {});
  assert.equal(result.length, 85); assert.equal(result[0].id, "f84");
  assert.equal(historyFoodCandidates(parseQuickFoodLine("филе 200"), list, [], ["f83"], {})[0].id, "f83");
});

test("каша предлагает геркулес, подтверждённый псевдоним переживает сохранение", () => {
  const line = parseQuickFoodLine("каша 100");
  const result = historyFoodCandidates(line, [soup, oats, fillet], [breakfast], [], {});
  assert.deepEqual(result.map((p) => p.id), [oats.id]);
  const aliases = { [quickAliasKey(line)]: oats.id };
  const normalized = normalizeState({ ...emptyState, products: [oats], quickFoodAliases: aliases });
  assert.equal(normalized.quickFoodAliases![quickAliasKey(line)], oats.id);
  const personal = parseQuickFoodLine("моя еда 100");
  assert.equal(historyFoodCandidates(personal, [oats, soup], [], [], { [quickAliasKey(personal)]: oats.id })[0].id, oats.id);
});

test("история и запомненный выбор не подменяют сухой рис и горох варёным", () => {
  const dry = product("dry", "Рис белый сухой"), cooked = product("cooked", "Рис белый варёный");
  const line = parseQuickFoodLine("рис 100");
  const history = [{ ...lunch, entries: [quickFoodEntry(cooked, 100, "x")] }];
  assert.deepEqual(historyFoodCandidates(line, [dry, cooked], history, [cooked.id], { [quickAliasKey(line)]: cooked.id }).map((p) => p.id), [dry.id]);
  assert.equal(historyFoodCandidates(parseQuickFoodLine("рис вар 100"), [dry, cooked], history, [], {})[0].id, cooked.id);
});

test("удалённая карточка восстанавливается из БЖУ истории без изменения старой записи", () => {
  const old = JSON.stringify(breakfast);
  const pool = quickFoodProductPool([], [breakfast]);
  assert.equal(pool.length, 1); assert.equal(pool[0].kcal, oats.kcal); assert.ok(pool[0].id.startsWith("history:"));
  assert.equal(quickFoodProductPool([oats], [breakfast]).length, 1);
  assert.equal(quickFoodProductPool([], [breakfast, breakfast]).length, 1);
  assert.equal(JSON.stringify(breakfast), old);
});

test("предпросмотр распределяет завтрак и обед по прошлым месяцам и берёт типичное время", () => {
  const history = [breakfast, lunch, { ...breakfast, id: "b2", date: "2026-02-01", time: "08:30" }, { ...breakfast, id: "b3", date: "2026-02-02", time: "08:20" }];
  const destinations = historyDestinations([], history);
  const b = destinations.find((d) => d.title === "Завтрак")!, l = destinations.find((d) => d.title === "Обед")!;
  assert.equal(b.time, "08:20"); assert.equal(l.time, "13:30");
  assert.equal(suggestDestination(oats, destinations, history), b.key);
  assert.equal(suggestDestination(fillet, destinations, history), l.key);
  const today = { ...breakfast, id: "current", date: "2026-03-01", time: "09:00", entries: [] };
  const existing = historyDestinations([today], history);
  assert.equal(existing.filter((d) => d.title === "Завтрак").length, 1);
  assert.equal(existing.find((d) => d.mealId === "current")!.time, "09:00");
});

test("подтверждение атомарно создаёт разные приёмы, сохраняет псевдонимы и историю", () => {
  const state = { ...emptyState, products: [oats, fillet], meals: [breakfast, lunch] };
  const original = JSON.stringify(state);
  const destinations = historyDestinations([], state.meals);
  let id = 0;
  const result = applyQuickFoodPlan(state, "2026-03-01", destinations.map((d) => ({ destination: d, entries: [quickFoodEntry(d.title === "Завтрак" ? oats : fillet, 200, "pending")] })), { "any:каша": oats.id }, () => `new-${++id}`);
  assert.equal(result.meals.length, 4);
  assert.deepEqual(result.meals.slice(0, 2), state.meals);
  assert.ok(result.meals.slice(2).every((m) => m.date === "2026-03-01" && m.entries.length === 1));
  assert.equal(result.quickFoodAliases!["any:каша"], oats.id);
  assert.equal(JSON.stringify(state), original);
  assert.equal(new Set(result.meals.slice(2).flatMap((m) => [m.id, ...m.entries.map((e) => e.id)])).size, 4);
});

test("нет истории — честное время по умолчанию; транзакция отвергает неверные назначения", () => {
  const destinations = historyDestinations([], []);
  assert.equal(destinations.length, 1); assert.equal(destinations[0].fromHistory, undefined);
  const state = { ...emptyState, meals: [breakfast] };
  assert.equal(applyQuickFoodPlan(state, "2026-03-01", [{ destination: { ...destinations[0], mealId: breakfast.id }, entries: [quickFoodEntry(oats, 100, "x")] }], {}, () => "id"), state);
  assert.equal(applyQuickFoodPlan(state, "2026-03-01", [{ destination: { ...destinations[0], time: "99:00" }, entries: [quickFoodEntry(oats, 100, "x")] }], {}, () => "id"), state);
  assert.equal(applyQuickFoodPlan(state, "2026-03-01", [], {}, () => "id"), state);
});

test("безымянные приёмы утром и вечером не сливаются в одну карточку", () => {
  const history = [{ ...breakfast, title: "", time: "08:00" }, { ...lunch, title: "", time: "18:00" }];
  const destinations = historyDestinations([], history);
  assert.equal(destinations.length, 2);
  assert.notEqual(suggestDestination(oats, destinations, history), suggestDestination(fillet, destinations, history));
});

test("подтверждённая карточка из истории сохраняется в базе и переживает перезапуск", () => {
  const pool = quickFoodProductPool([], [breakfast]);
  const state = { ...emptyState, meals: [breakfast] };
  const destination = historyDestinations([], [breakfast])[0];
  let id = 0;
  const next = applyQuickFoodPlan(state, "2026-03-01", [{ destination, entries: [quickFoodEntry(pool[0], 150, "pending")] }], { "any:каша": pool[0].id }, () => `id${++id}`);
  const restored = normalizeState(JSON.parse(JSON.stringify(next)));
  assert.ok(restored.products.some((p) => p.id === pool[0].id && p.kcal === oats.kcal));
  assert.equal(restored.meals.find((m) => m.date === "2026-03-01")!.entries[0].grams, 150);
  assert.equal(restored.quickFoodAliases!["any:каша"], pool[0].id);
});

test("добавление в существующий приём сохраняет его время, название и старые строки", () => {
  const meal = { ...breakfast, id: "current", date: "2026-03-01", time: "09:30" };
  const state = { ...emptyState, meals: [meal] };
  const destination = { ...historyDestinations([meal], [breakfast])[0], time: "10:00", title: "Другое" };
  const next = applyQuickFoodPlan(state, meal.date, [{ destination, entries: [quickFoodEntry(fillet, 200, "pending")] }], {}, () => "new-entry");
  assert.equal(next.meals.length, 1);
  assert.equal(next.meals[0].time, "09:30"); assert.equal(next.meals[0].title, meal.title);
  assert.deepEqual(next.meals[0].entries[0], meal.entries[0]);
  assert.equal(next.meals[0].entries.length, 2); assert.equal(meal.entries.length, 1);
});

test("невалидные персональные названия из бэкапа отбрасываются", () => {
  const restored = normalizeState({ ...emptyState, quickFoodAliases: { "any:каша": oats.id, invalid: 1, other: null } });
  assert.deepEqual(restored.quickFoodAliases, { "any:каша": oats.id });
});
