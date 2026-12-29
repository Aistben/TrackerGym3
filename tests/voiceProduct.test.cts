import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import VoiceProduct from "../src/components/VoiceProduct";
import { parseVoiceProduct, spokenNumber, readVoiceResults, mergeVoicePatch } from "../src/lib/voiceProduct";

test("подписанные поля голосом разбираются на название и БЖУ на 100г", () => {
  const result = parseVoiceProduct("Название — йогурт клубничный. На сто граммов: калории 85, белки 6, жиры 2,5, углеводы 10.");
  assert.deepEqual(result.patch, { name: "Йогурт клубничный", kcal: "85", protein: "6", fat: "2.5", carbs: "10" });
  assert.deepEqual(result.warnings, []);
});

test("словесные числа, нули и дроби поддерживаются без угадывания", () => {
  for (const [word, value] of [["двести тридцать пять", 235], ["восемьдесят пять", 85], ["ноль", 0], ["два с половиной", 2.5], ["две целых пять десятых", 2.5], ["ноль запятая ноль пять", 0.05], ["три точка 05", 3.05], ["два запятая двадцать пять", 2.25]] as const) assert.equal(spokenNumber(word), value, word);
  for (const word of ["два три", "сто сто", "-2", "два или три", "2/3", "пятьдесят двадцать"]) assert.equal(spokenNumber(word), null, word);
  assert.deepEqual(parseVoiceProduct("Калорийность двести тридцать пять, белки шесть, жиры два с половиной, углеводы ноль").patch, { kcal: "235", protein: "6", fat: "2.5", carbs: "0" });
});

test("единицы и значения в любом порядке не становятся новыми полями", () => {
  const r = parseVoiceProduct("Белки 6 граммов. Жиры 2,5 г. Углеводы 10. Калории 85 ккал.");
  assert.deepEqual(r.patch, { protein: "6", fat: "2.5", carbs: "10", kcal: "85" });
  assert.deepEqual(r.warnings, []);
  assert.equal(parseVoiceProduct("Калории восемьдесят пять килокалорий").patch.kcal, "85");
});

test("неподписанные, отрицательные, неоднозначные и слишком большие значения не подставляются", () => {
  assert.deepEqual(parseVoiceProduct("Йогурт 85 6 2 10").patch, {});
  for (const text of ["Жиры -5", "Жиры минус пять", "Жиры 101", "Калории 1001", "Белки два или три", "Белки 2 мг"]) {
    const result = parseVoiceProduct(text);
    assert.deepEqual(result.patch, {}, text); assert.ok(result.warnings.length, text);
  }
  assert.equal(parseVoiceProduct("Название Белкина еда. Белки 5").patch.name, "Белкина еда");
});

test("значения на порцию или иную массу не попадают в поля на 100г", () => {
  for (const basis of ["на порцию", "на одну порцию", "на 200 граммов", "на пятьдесят грамм", "на 250 мл"]) {
    const result = parseVoiceProduct(`Название йогурт. ${basis}. Калории 85 белки 6 жиры 2 углеводы 10`);
    assert.deepEqual(result.patch, { name: "Йогурт" }, basis); assert.ok(result.warnings.length);
  }
  assert.equal(parseVoiceProduct("На 100 мл. Калории 50").patch.kcal, "50");
});

test("повторённое поле использует последнюю явно распознанную величину", () => {
  assert.equal(parseVoiceProduct("Жиры 5. Жиры 2,5").patch.fat, "2.5");
  assert.equal(parseVoiceProduct("Жиры 5. Жиры непонятно").patch.fat, "5");
});

test("компактный голосовой ввод без отдельного экрана и лишних действий", () => {
  const html = renderToStaticMarkup(React.createElement(VoiceProduct, { onStart: () => {}, onPatch: () => {} }));
  assert.ok(html.includes("Записать голосом"));
  assert.ok(html.includes("Голосовой ввод недоступен"));
  for (const text of ["Продолжить диктовку", "Повторить без индикатора", "Проверить в форме", "Назови поля", "textarea", "voice-fields"]) assert.ok(!html.includes(text), text);
  assert.match(html, /disabled=""[^>]*>Записать голосом/);
});

test("дробная масса базы не принимается за стандартные 100г", () => {
  for (const basis of ["на 100.5 граммов", "на 100,5 г", "на 0.1 кг"]) {
    const result = parseVoiceProduct(`${basis}. Калории 85 белки 6`);
    if (basis.includes("кг")) {
      // Unrecognised units must never be silently treated as a numeric field.
      assert.ok(result.patch.kcal === undefined || result.warnings.length);
    } else {
      assert.equal(result.patch.kcal, undefined); assert.ok(result.warnings.length);
    }
  }
});


test("промежуточные слова доступны для предпросмотра, но не выдаются за окончательные", () => {
  const result = readVoiceResults("", [{ isFinal: false, 0: { transcript: "Название йогурт белки 6" } }]);
  assert.equal(result.finalText, "");
  assert.equal(result.visible, "Название йогурт белки 6");
  assert.equal(result.hasInterim, true);
  assert.deepEqual(parseVoiceProduct(result.finalText).patch, {});
  assert.equal(parseVoiceProduct(result.visible).patch.protein, "6");
});

test("повторные накопительные события не дублируют текст и учитывают исправления браузера", () => {
  const prefix = "Название йогурт";
  const first = readVoiceResults(prefix, [{ isFinal: false, 0: { transcript: "Жиры 25" } }]);
  const second = readVoiceResults(prefix, [{ isFinal: true, 0: { transcript: "Жиры 2,5" } }]);
  assert.equal(first.visible, "Название йогурт Жиры 25");
  assert.equal(second.finalText, "Название йогурт Жиры 2,5");
  assert.equal(second.hasInterim, false);
  assert.equal(parseVoiceProduct(second.finalText).patch.fat, "2.5");
});

test("продолжение диктовки сохраняет прошлые поля и новые предварительные слова", () => {
  const result = readVoiceResults("Название йогурт Калории 85", [
    { isFinal: true, 0: { transcript: "Белки 6" } },
    { isFinal: false, 0: { transcript: "Жиры 2,5" } },
  ]);
  assert.equal(result.finalText, "Название йогурт Калории 85 Белки 6");
  assert.equal(parseVoiceProduct(result.visible).patch.fat, "2.5");
  assert.equal(parseVoiceProduct(result.finalText).patch.fat, undefined);
});

test("без сервиса речи форма не заменяется отдельным предпросмотром", () => {
  const html = renderToStaticMarkup(React.createElement(VoiceProduct, { onStart: () => {}, onPatch: () => {} }));
  assert.ok(html.includes("Поля можно заполнить вручную"));
  assert.ok(!html.includes("<dl"));
});

const baseline = { name: "Исходное", kcal: "100", protein: "1", fat: "2", carbs: "3", brand: "Бренд" };
test("неявное название распознаётся без слова название, в том числе отдельно", () => {
  assert.deepEqual(parseVoiceProduct("Майонез").patch, { name: "Майонез" });
  assert.deepEqual(parseVoiceProduct("Соус. Жира 20 белков 2 углеводов 4 калорий 200").patch, { name: "Соус", fat: "20", protein: "2", carbs: "4", kcal: "200" });
  assert.deepEqual(parseVoiceProduct("Печенье шоколадное: калорий 450 жира 20 белки 7 углеводы 60").patch, { name: "Печенье шоколадное", kcal: "450", fat: "20", protein: "7", carbs: "60" });
});

test("все перестановки показателей сохраняют название и числа", () => {
  const permute = (parts: string[]): string[][] => parts.length ? parts.flatMap((part, i) => permute(parts.filter((_, j) => i !== j)).map((rest) => [part, ...rest])) : [[]];
  for (const parts of permute(["калории 450", "жиры 20", "белки 7", "углеводы 60"])) {
    assert.deepEqual(parseVoiceProduct(`Печенье шоколадное. ${parts.join(", ")}`).patch, { name: "Печенье шоколадное", kcal: "450", fat: "20", protein: "7", carbs: "60" });
  }
});

test("исправление числа обновляет поле, исчезновение фрагмента не очищает ячейку", () => {
  const first = { name: "Печенье", fat: "25" };
  const current = mergeVoicePatch(baseline, baseline, {}, first);
  assert.equal(current.fat, "25");
  const corrected = mergeVoicePatch(current, baseline, first, { name: "Печенье", fat: "2.5" });
  assert.equal(corrected.fat, "2.5"); assert.equal(corrected.brand, "Бренд");
  const removed = mergeVoicePatch(corrected, baseline, { name: "Печенье", fat: "2.5" }, { name: "Печенье" });
  assert.equal(removed.fat, "2.5");
  assert.equal(mergeVoicePatch({ ...corrected, fat: "7" }, baseline, { fat: "2.5" }, {}).fat, "7");
});

test("название на -на не считается указанием массы на порцию", () => {
  assert.deepEqual(parseVoiceProduct("Сметана жиры 20 граммов белки 2 калорий 200").patch, { name: "Сметана", fat: "20", protein: "2", kcal: "200" });
  assert.equal(parseVoiceProduct("Сметана на 200 граммов жиры 20 калорий 200").patch.fat, undefined);
  assert.equal(parseVoiceProduct("Молоко 2,5%").patch.name, "Молоко 2,5%");
});

test("пустое событие распознавания не считается полученными словами, даже с прежним текстом", () => {
  for (const results of [[], [{ isFinal: false, 0: { transcript: "  " } }], [{ isFinal: true, 0: { transcript: "" } }]]) {
    const result = readVoiceResults("Соус калории 200", results);
    assert.equal(result.visible, "Соус калории 200");
    assert.equal(result.hasWords, false);
    assert.equal(result.hasInterim, false);
  }
  assert.equal(readVoiceResults("", [{ isFinal: false, 0: { transcript: "Майонез" } }]).hasWords, true);
});


test("последовательные команды и пересмотр фраз не стирают соседние поля", () => {
  let draft = { name: "", kcal: "", protein: "", fat: "", carbs: "" };
  const initial = { ...draft };
  let previous = {};
  for (const text of [
    "Шоколад", "Шоколад калории 320", "Шоколад калории 320 белки 5",
    "Шоколад калории 320 белки 5 жиры 10",
    "Шоколад калории 320 белки 5 жиры углеводы",
    "Шоколад калории 320 белки 5 жиры углеводы 10",
    "Пять белки 5", "Калории 20", "Жиры", "Жиры 12",
  ]) {
    const patch = parseVoiceProduct(text).patch;
    draft = mergeVoicePatch(draft, initial, previous, patch);
    previous = { ...previous, ...patch };
  }
  assert.deepEqual(draft, { name: "Шоколад", kcal: "20", protein: "5", fat: "12", carbs: "10" });
});

test("распознанные жоры и жары работают как команда жиров, не как название", () => {
  for (const label of ["жиры", "жиров", "жоры", "жары"]) {
    assert.deepEqual(parseVoiceProduct(`Шоколад калории 320 белки 5 ${label} 10 углеводы 50`).patch,
      { name: "Шоколад", kcal: "320", protein: "5", fat: "10", carbs: "50" });
  }
  assert.deepEqual(parseVoiceProduct("Пять белки 5").patch, { protein: "5" });
});


test("жиры заполняются при первом результате с пунктуацией сервиса речи", () => {
  for (const ending of ["", ".", "!", "?", "…", ",", ";"]) {
    for (const label of ["Жиры", "Белки", "Углеводы"]) {
      const key = label === "Жиры" ? "fat" : label === "Белки" ? "protein" : "carbs";
      assert.equal(parseVoiceProduct(`${label}: 20${ending}`).patch[key], "20");
    }
  }
});

test("незаконченная команда калорий не поглощает предыдущее число жиров", () => {
  for (const label of ["калорий", "калории", "ккал"]) {
    assert.equal(parseVoiceProduct(`Шоколад жиры 20 ${label}`).patch.fat, "20");
    assert.deepEqual(parseVoiceProduct(`Шоколад жиры 20 ${label} 320`).patch,
      { name: "Шоколад", fat: "20", kcal: "320" });
  }
});

test("связки между командами не мешают первому заполнению, неизвестные слова не угадываются", () => {
  for (const link of ["и", "а", "далее", "затем"]) {
    assert.deepEqual(parseVoiceProduct(`Жиры 20 ${link} углеводы 10`).patch, { fat: "20", carbs: "10" });
  }
  for (const text of ["Жиры 20 или 30", "Жиры -20!", "Жиры 20 мг!", "Жиры 20 непонятно белки 5"]) {
    assert.equal(parseVoiceProduct(text).patch.fat, undefined, text);
  }
});

test("первое событие с жирами немедленно обновляет форму без повторения", () => {
  const initial = { name: "Шоколад", kcal: "320", protein: "5", fat: "", carbs: "" };
  for (const isFinal of [false, true]) {
    const { visible } = readVoiceResults("Шоколад калории 320 белки 5.", [
      { isFinal, 0: { transcript: "Жиры 20!" } },
    ]);
    const patch = parseVoiceProduct(visible).patch;
    const draft = mergeVoicePatch(initial, initial, {}, patch);
    assert.equal(draft.fat, "20");
    assert.equal(draft.protein, "5");
    assert.equal(draft.kcal, "320");
  }
});
