import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("голосовая форма не открывает второй микрофон ради индикатора", () => {
  const source = readFileSync("src/components/VoiceProduct.tsx", "utf8");
  for (const forbidden of ["getUserMedia", "AudioContext", "createMediaStreamSource", "requestAnimationFrame", "createAnalyser"]) assert.ok(!source.includes(forbidden), forbidden);
  assert.ok(source.includes("new Constructor()"));
});

test("индикатор и ожидание текста связаны с событиями самого распознавателя", () => {
  const source = readFileSync("src/components/VoiceProduct.tsx", "utf8");
  for (const event of ["r.onsoundstart =", "r.onsoundend =", "r.onspeechstart =", "r.onspeechend =", "r.onresult ="]) assert.ok(source.includes(event), event);
  assert.ok(source.includes("if (!hasWords) return"));
  assert.ok(source.includes("Слушаю · ожидаю текст"));
  assert.ok(source.includes("Речь распознаётся"));
});
