import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPeriodText,
  fullWeekdayDate,
  monthLabel,
  monthRange,
  monthShortLabel,
  periodDays,
  periodLabel,
  shiftMonth,
  summarizePeriod,
  weekRange,
} from "../src/lib/periodText";
import type { Meal, Targets } from "../src/lib/types";

const targets: Targets = { calories: 2100, protein: 150, fat: 70, carbs: 230, bmr: 1700, tdee: 2400 };

function meal(id: string, date: string, time: string, title: string, name: string, grams: number, kcal: number, protein: number, fat: number, carbs: number): Meal {
  return {
    id,
    date,
    title,
    time,
    entries: [{ id: `${id}-e`, name, grams, kcal, protein, fat, carbs }],
  };
}

const october: Meal[] = [
  meal("m1", "2026-10-30", "08:30", "Завтрак", "Овсянка", 100, 350, 12, 6, 62),
  meal("m2", "2026-10-30", "13:30", "Обед", "Творог 5%", 200, 121, 17, 5, 3),
  meal("m3", "2026-11-02", "19:00", "Ужин", "Рыба", 150, 120, 20, 4, 0),
];

test("границы месяца — от первого до последнего дня", () => {
  assert.deepEqual(monthRange("2026-11-04"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(monthRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(monthLabel("2026-11-04"), "ноябрь 2026");
  assert.equal(monthShortLabel("2026-11-04"), "ноя 2026");
});

test("неделя начинается с понедельника", () => {
  // 4 ноября 2026 — среда
  assert.deepEqual(weekRange("2026-11-04"), { from: "2026-11-02", to: "2026-11-08" });
  // воскресенье закрывает ту же неделю, а не начинает новую
  assert.deepEqual(weekRange("2026-11-08"), { from: "2026-11-02", to: "2026-11-08" });
  assert.deepEqual(weekRange("2026-11-09"), { from: "2026-11-09", to: "2026-11-15" });
});

test("дни периода включают оба конца, пустой период — ноль дней", () => {
  assert.deepEqual(periodDays("2026-10-30", "2026-11-02"), ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  assert.deepEqual(periodDays("2026-11-02", "2026-10-30"), []);
});

test("подпись периода: месяц, если границы в одном месяце, иначе даты", () => {
  assert.equal(periodLabel("2026-11-01", "2026-11-30"), "ноябрь 2026");
  assert.equal(periodLabel("2026-10-26", "2026-11-01"), "26.10.2026 – 01.11.2026");
});

test("итог за месяц складывает дни и не берёт соседний месяц", () => {
  const summary = summarizePeriod(october, ...Object.values(monthRange("2026-10-01")) as [string, string]);

  assert.equal(summary.days, 31);
  assert.equal(summary.daysWithEntries, 1);
  // овсянка 100 г + творог 200 г
  assert.equal(Math.round(summary.totals.kcal), 350 + 242);
  assert.equal(Math.round(summary.totals.protein), 12 + 34);
  assert.equal(summary.emptyDays.length, 30);
  assert.equal(summary.emptyDays[0], "2026-10-01");
  assert.ok(!summary.emptyDays.includes("2026-10-30"));
});

test("среднее считается по дням с записями, а не по всем дням месяца", () => {
  const summary = summarizePeriod(october, "2026-10-01", "2026-10-31");
  assert.equal(Math.round(summary.average.kcal), 350 + 242);
});

test("текст за месяц: по дню на строку, итог и среднее внизу", () => {
  const text = buildPeriodText({ from: "2026-10-01", to: "2026-10-31", meals: october, targets, name: "Тест" });

  assert.match(text, /^Питание за октябрь 2026/);
  assert.match(text, /Период: 01\.10\.2026 – 31\.10\.2026/);
  assert.match(text, /Профиль: Тест/);
  assert.match(text, /Норма в день: 2 100 ккал · белки 150 г · жиры 70 г · углеводы 230 г/);
  assert.match(text, /пятница, 30 октября 2026 — 592 ккал · Б 46 г · Ж 16 г · У 68 г/);
  assert.match(text, /Всего за период: 592 ккал · Б 46 г · Ж 16 г · У 68 г/);
  assert.match(text, /Дней с записями: 1 из 31/);
  assert.match(text, /В среднем за день: 592 ккал · Б 46 г · Ж 16 г · У 68 г/);
  assert.match(text, /Без записей: 1, 2, 3/);
  assert.ok(!text.includes("Рыба"), "продукты соседнего месяца в текст не попадают");
});

test("без записей текст честно говорит, что пусто", () => {
  const text = buildPeriodText({ from: "2026-09-01", to: "2026-09-30", meals: october, targets });

  assert.match(text, /За этот период записей нет\./);
  assert.match(text, /Всего за период: 0 ккал · Б 0 г · Ж 0 г · У 0 г/);
  assert.match(text, /Дней с записями: 0 из 30/);
  assert.ok(!text.includes("В среднем за день"), "среднее по пустому периоду не выводится");
  assert.ok(!text.includes("Профиль:"), "без имени строка профиля не выводится");
});

test("режим «с продуктами» добавляет приёмы пищи и граммовки", () => {
  const text = buildPeriodText({ from: "2026-10-30", to: "2026-10-30", meals: october, targets, includeProducts: true });

  assert.match(text, /пятница, 30 октября 2026 — 592 ккал/);
  assert.match(text, /   • 08:30 Завтрак — 350 ккал · Б 12 г · Ж 6 г · У 62 г/);
  assert.match(text, /      • Овсянка — 100 г · 350 ккал/);
  assert.match(text, /   • 13:30 Обед — 242 ккал/);
  // приёмы идут по времени
  assert.ok(text.indexOf("08:30 Завтрак") < text.indexOf("13:30 Обед"));
});

test("соседний месяц сдвигается через границу года", () => {
  assert.equal(shiftMonth("2026-01-01", -1), "2025-12-01");
  assert.equal(shiftMonth("2026-12-15", 1), "2027-01-01");
});

test("полная дата с днём недели для выгрузки", () => {
  assert.equal(fullWeekdayDate("2026-11-04"), "среда, 4 ноября 2026");
  assert.equal(fullWeekdayDate("2026-10-30"), "пятница, 30 октября 2026");
});

test("всё время: месяцы по порядку, все записи и общие итоги без пустых месяцев", async () => {
  const { buildAllTimeText } = await import("../src/lib/periodText");
  const text = buildAllTimeText({ meals: [...october].reverse(), targets });
  assert.ok(text.includes("Питание за всё время — по месяцам"));
  assert.ok(text.indexOf("Питание за октябрь 2026") < text.indexOf("Питание за ноябрь 2026"));
  assert.ok(text.includes("Всего за всё время: 772 ккал · Б 76 г · Ж 22 г · У 68 г"));
  assert.ok(text.includes("Дней с записями за всё время: 2"));
  assert.ok(text.includes("Месяцев с записями: 2"));
  assert.ok(!text.includes("Овсянка"));
});

test("всё время: продукты по галочке и история разных лет", async () => {
  const { buildAllTimeText } = await import("../src/lib/periodText");
  const old = meal("old", "2020-01-01", "08:00", "Завтрак", "Хлеб", 50, 200, 8, 2, 40);
  const text = buildAllTimeText({ meals: [...october, old, { ...old, id: "empty", date: "2010-01-01", entries: [] }], targets, includeProducts: true });
  assert.ok(text.includes("Питание за январь 2020"));
  assert.ok(text.includes("Овсянка — 100 г"));
  assert.ok(text.includes("Хлеб — 50 г"));
  assert.ok(!text.includes("Питание за январь 2010"));
  assert.ok(!text.includes("Питание за февраль 2020"));
  assert.ok(text.includes("Всего за всё время: 872 ккал"));
  assert.ok(text.includes("Дней с записями за всё время: 3"));
});

test("всё время: пустой дневник не даёт NaN и пустых месяцев", async () => {
  const { buildAllTimeText } = await import("../src/lib/periodText");
  const text = buildAllTimeText({ meals: [], targets });
  assert.ok(text.includes("Записей о питании пока нет"));
  assert.ok(!text.includes("NaN"));
});

test("вес синхронизирован по месяцам: пропуск переносит прошлый замер, не будущий", async () => {
  const { buildAllTimeText } = await import("../src/lib/periodText");
  const meals = ["2026-01-10", "2026-02-10", "2026-03-10", "2026-04-10"].map((date, i) =>
    meal(String(i), date, "08:00", "Завтрак", "Хлеб", 100, 200, 8, 2, 40));
  const text = buildAllTimeText({ meals, targets, weights: [
    { date: "2026-04-10", weight: 83 }, { date: "2026-01-01", weight: 80 }, { date: "2026-03-10", weight: 81 },
  ] });
  const feb = text.split("Питание за февраль 2026")[1].split("Питание за март 2026")[0];
  assert.ok(feb.includes("Вес на начало месяца: 80 кг"));
  assert.ok(feb.includes("Вес на конец месяца: 80 кг (замер 01.01.2026)"));
  assert.ok(!feb.includes("81 кг"));
  assert.ok(feb.includes("В этом месяце взвешиваний нет"));
  const march = text.split("Питание за март 2026")[1].split("Питание за апрель 2026")[0];
  assert.ok(march.includes("Вес на начало месяца: 80 кг"));
  assert.ok(march.includes("Вес на конец месяца: 81 кг"));
  assert.ok(march.includes("Изменение веса по замерам: +1 кг"));
  assert.ok(text.includes("Вес по всей истории: 80 кг (01.01.2026) → 83 кг (10.04.2026)"));
});

test("месячный экспорт: все замеры по порядку, без выдуманного веса до первого замера", () => {
  const text = buildPeriodText({ from: "2026-11-01", to: "2026-11-30", meals: [], targets, weights: [
    { date: "2026-11-20", weight: 79.5 }, { date: "2026-11-05", weight: 80 }, { date: "2026-12-01", weight: 83 },
  ] });
  assert.ok(text.includes("Вес на начало месяца: нет замера на начало месяца"));
  assert.ok(text.includes("05.11.2026 — 80 кг → 20.11.2026 — 79,5 кг"));
  assert.ok(text.includes("Вес на конец месяца: 79,5 кг"));
  assert.ok(text.includes("Изменение веса по замерам: -0,5 кг"));
  assert.ok(!text.includes("83 кг"));
});

test("всё время: месяцы только с весом также экспортируются, деления на ноль нет", async () => {
  const { buildAllTimeText } = await import("../src/lib/periodText");
  const text = buildAllTimeText({ meals: [], targets, weights: [{ date: "2025-12-01", weight: 80 }] });
  assert.ok(text.includes("Питание за декабрь 2025"));
  assert.ok(text.includes("Вес на конец месяца: 80 кг"));
  assert.ok(!text.includes("NaN"));
  assert.ok(!text.includes("Infinity"));
  const none = buildPeriodText({ from: "2026-01-01", to: "2026-01-31", meals: [], targets, weights: [] });
  assert.ok(none.includes("Вес на конец месяца: нет данных"));
});
