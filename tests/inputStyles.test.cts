import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("текстовые поля не показывают белый уголок/ручку изменения размера", () => {
  const css = readFileSync("src/index.css", "utf8");
  assert.match(css, /::-webkit-scrollbar-corner,\s*::-webkit-resizer\s*\{\s*background:\s*transparent/);
  assert.match(css, /::-webkit-scrollbar-track\s*\{\s*background:\s*transparent/);
  assert.match(css, /textarea\.field\s*\{\s*resize:\s*none/);
  assert.match(css, /::-webkit-scrollbar-thumb\s*\{\s*background:\s*#5a4689/);
});

test("фокус полей приглушён, но виден; клавиатурная навигация кнопок сохранена", () => {
  const css = readFileSync("src/index.css", "utf8");
  const focus = css.match(/\.field:focus\s*\{([^}]+)\}/)![1];
  assert.ok(!focus.includes("--color-acc2"));
  assert.ok(focus.includes("border-color: rgb(172 154 205 / .5)"));
  assert.ok(focus.includes("box-shadow: 0 0 0 2px"));
  assert.match(css, /\.field:focus-visible\s*\{\s*outline:\s*1px solid/);
  assert.match(css, /(?:^|\n):focus-visible\s*\{\s*outline:\s*2px solid/);
});
