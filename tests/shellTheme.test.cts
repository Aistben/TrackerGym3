import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("оболочка запрашивает тёмную схему, цвет браузера совпадает с меню и манифестом", () => {
  const html = readFileSync("index.html", "utf8");
  const css = readFileSync("src/index.css", "utf8");
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  assert.match(html, /<meta name="color-scheme" content="dark"/);
  assert.match(html, /<meta name="theme-color" content="#181823"/);
  assert.match(css, /html\s*\{[^}]*color-scheme:\s*dark/);
  assert.match(css, /\[data-bottom-nav\]\s*\{\s*background:\s*rgb\(24 24 35/);
  assert.equal(manifest.theme_color, "#181823");
  assert.equal(manifest.background_color, "#14141f");
  assert.match(html, /viewport-fit=cover/);
});
