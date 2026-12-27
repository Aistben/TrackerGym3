import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import KnowledgeView from "../src/components/KnowledgeView";
import { KNOWLEDGE_ARTICLES, KNOWLEDGE_SOURCES, KNOWLEDGE_DISCLAIMER, knowledgeMealExample } from "../src/lib/knowledge";
import { sumTotals } from "../src/lib/nutrition";
import { SEED_PRODUCTS } from "../src/lib/seed";

test("база содержит три уникальных проверяемых научных источника и конспект для каждого", () => {
  assert.equal(KNOWLEDGE_SOURCES.length, 3);
  assert.equal(KNOWLEDGE_ARTICLES.length, 3);
  assert.equal(new Set(KNOWLEDGE_SOURCES.map((s) => s.doi)).size, 3);
  assert.equal(new Set(KNOWLEDGE_ARTICLES.map((a) => a.id)).size, 3);
  for (const source of KNOWLEDGE_SOURCES) {
    assert.equal(new URL(source.url).hostname, "pmc.ncbi.nlm.nih.gov");
    assert.ok(source.title && source.authors && source.kind);
    assert.match(source.doi, /^10\./);
    assert.ok(KNOWLEDGE_ARTICLES.some((article) => article.sourceId === source.id));
  }
});

test("подробные конспекты содержат ограничения и корректно передают числа исследования", () => {
  for (const article of KNOWLEDGE_ARTICLES) {
    assert.ok(article.sections.length >= 4);
    assert.ok(article.sections.every((section) => section.paragraphs.length >= 2));
    assert.ok(article.limitations.length > 150);
    const words = article.sections.flatMap((s) => s.paragraphs).join(" ").split(/\s+/).length;
    assert.ok(words > 400, `${article.id}: ${words} слов`);
  }
  const study = KNOWLEDGE_ARTICLES.find((a) => a.id === "surplus-study")!;
  assert.ok(study.limitations.includes("21"));
  assert.ok(study.limitations.includes("17"));
  assert.ok(study.sections.some((s) => s.paragraphs.some((p) => p.includes("лучшие изменения жима"))));
  assert.ok(KNOWLEDGE_DISCLAIMER.includes("не персональная диета"));
  assert.ok(KNOWLEDGE_DISCLAIMER.includes("не меняют нормы"));
});

test("меню — вычисляемый пример, карточки существуют, исходная база не меняется", () => {
  const original = JSON.stringify(SEED_PRODUCTS);
  const result = knowledgeMealExample();
  assert.equal(result.meals.length, 4);
  assert.deepEqual(result.totals, sumTotals(result.meals.flatMap((meal) => meal.entries)));
  assert.ok(result.totals.kcal > 2500 && result.totals.kcal < 3200);
  for (const meal of result.meals) {
    for (const entry of meal.entries) {
      assert.ok(entry.grams > 0);
      assert.ok(SEED_PRODUCTS.some((p) => p.id === entry.productId));
    }
  }
  assert.equal(JSON.stringify(SEED_PRODUCTS), original);
});

test("страница показывает поиск, три конспекта, безопасные ссылки и предупреждения", () => {
  const html = renderToStaticMarkup(React.createElement(KnowledgeView));
  for (const label of ["База знаний", "Найти в конспектах", "Пример дня питания", "Границы выводов", "не полные переводы книг", "Для здоровых взрослых"]) assert.ok(html.includes(label), label);
  assert.equal((html.match(/class="card knowledge-article"/g) ?? []).length, 3);
  for (const source of KNOWLEDGE_SOURCES) {
    assert.ok(html.includes(`id="knowledge-source-${source.id}"`));
    assert.ok(html.includes(`href="${source.url}" target="_blank" rel="noopener noreferrer"`));
    assert.ok(html.includes(source.doi));
  }
});
