export type VoiceProductKey = "name" | "kcal" | "protein" | "fat" | "carbs";
export type VoiceProductPatch = Partial<Record<VoiceProductKey, string>>;
export interface VoiceProductResult { patch: VoiceProductPatch; warnings: string[] }

const numbers: Record<string, number> = {
  ноль: 0, нуль: 0, один: 1, одна: 1, одно: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5,
  шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13,
  четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80,
  девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600,
  семьсот: 700, восемьсот: 800, девятьсот: 900, тысяча: 1000,
};
function integer(words: string): number | null {
  const tokens = words.trim().split(/\s+/);
  if (tokens.length === 1 && /^\d+$/.test(tokens[0])) return Number(tokens[0]);
  // Hundreds -> tens -> units only. Do not guess "два три" or "сто сто".
  let last = Infinity, sum = 0;
  for (const token of tokens) {
    const n = numbers[token];
    if (n === undefined || n >= last || (sum && (n === 0 || last < 20 || n >= 100 || (last < 100 && n >= 10)))) return null;
    sum += n; last = n;
  }
  return sum;
}
export function spokenNumber(text: string): number | null {
  const value = text.trim().toLowerCase().replace(/ё/g, "е");
  if (/^\d+(?:[.,]\d+)?$/.test(value)) return Number(value.replace(",", "."));
  const half = value.match(/^(.+?)\s+с половиной$/);
  if (half) { const n = integer(half[1]); return n === null ? null : n + 0.5; }
  const parts = value.split(/\s+(?:запятая|точка|целая|целых)\s+/);
  if (parts.length === 1) return integer(value);
  if (parts.length !== 2) return null;
  const whole = integer(parts[0]);
  let fraction = parts[1].replace(/\s+(десятых|сотых|тысячных)$/, "");
  const unit = parts[1].match(/(десятых|сотых|тысячных)$/)?.[1];
  const digitTokens = fraction.split(/\s+/);
  const digitSequence = !unit && digitTokens.every((t) => numbers[t] !== undefined && numbers[t] < 10);
  const n = digitSequence ? Number(digitTokens.map((t) => numbers[t]).join("")) : integer(fraction);
  if (whole === null || n === null) return null;
  let digits: string;
  if (unit) {
    const width = unit === "десятых" ? 1 : unit === "сотых" ? 2 : 3;
    if (n >= 10 ** width) return null;
    digits = String(n).padStart(width, "0");
  } else {
    if (/^\d+$/.test(fraction)) digits = fraction;
    else {
      const tokens = fraction.split(/\s+/);
      if (tokens.every((t) => numbers[t] !== undefined && numbers[t] < 10)) digits = tokens.map((t) => numbers[t]).join("");
      else digits = String(n);
    }
  }
  fraction = digits;
  return Number(`${whole}.${fraction}`);
}

/** Only explicitly labelled nutrition values, always per 100g/100ml.
 * Parse complete final speech results; interim text is display-only.
 */
export function parseVoiceProduct(transcript: string): VoiceProductResult {
  let text = transcript.toLowerCase().replace(/ё/g, "е").replace(/[–—]/g, " ");
  const numericTail = ["\\d+(?:[.,]\\d+)?", ...Object.keys(numbers)].join("|");
  text = text.replace(new RegExp(`(${numericTail})\\s+(?:ккал|килокалорий|калорий)(?=[\\s.,;:]|$)`, "gu"), "$1");
  const patch: VoiceProductPatch = {};
  const warnings: string[] = [];
  const label = /название|калорийность|калори[ийяю]+|килокалори[ийяю]+|ккал|бел(?:ки|ок|ка|ков)|жир(?:ы|а|ов)?|углевод(?:ы|ов|а)?/gu;
  const matches = [...text.matchAll(label)];
  // Cyrillic word boundaries are not supported by JS \b. Check letters explicitly.
  const anchors = matches.filter((m) => !/[\p{L}]/u.test(text[m.index! - 1] ?? "") && !/[\p{L}]/u.test(text[m.index! + m[0].length] ?? ""));
  if (!anchors.length) return { patch, warnings: transcript.trim() ? ["Не найдены подписи полей. Скажи: «Название… Калории… Белки… Жиры… Углеводы…»."] : [] };
  const basis = [...text.matchAll(/на\s+([^:;!?]+?)\s*(?:грамм(?:а|ов)?|миллилитр(?:а|ов)?|мл|г)(?=[\s,:;.!?]|$)/gu)];
  const badBasis = /на\s+(?:одну\s+)?порци[юи]/u.test(text) || basis.some((m) => spokenNumber(m[1]) !== 100);
  if (badBasis) warnings.push("Форма рассчитана на 100 г / 100 мл. Значения на порцию или другую массу не подставлены — пересчитай их вручную.");
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], word = a[0];
    const key: VoiceProductKey = word === "название" ? "name" : /^(кал|кил|ккал)/.test(word) ? "kcal" : word.startsWith("бел") ? "protein" : word.startsWith("жир") ? "fat" : "carbs";
    let content = text.slice(a.index! + word.length, anchors[i + 1]?.index ?? text.length).trim();
    // Basis declaration can occur between name and values; it is never a value.
    content = content.replace(/на\s+.+?\s*(?:грамм(?:а|ов)?|миллилитр(?:а|ов)?|мл|г)(?=[\s,:;.!?]|$)/gu, " ").replace(/на\s+(?:одну\s+)?порци[юи]/gu, " ");
    content = content.replace(/^[\s,:;.]+|[\s,:;.]+$/g, "").replace(/^(?:это|равно|составляют|составляет)\s+/u, "");
    if (key === "name") {
      const name = content.replace(/[«»"]/g, "").trim();
      if (name) patch.name = name.charAt(0).toUpperCase() + name.slice(1);
      continue;
    }
    if (badBasis) continue;
    content = content.replace(/\s*(?:грамм(?:а|ов)?|г|килокалори[ийяю]+|ккал)\.?\s*$/u, "").trim();
    const value = spokenNumber(content);
    const max = key === "kcal" ? 1000 : 100;
    if (value === null || !Number.isFinite(value) || value < 0 || value > max) {
      delete patch[key];
      warnings.push(`Не удалось однозначно прочитать поле «${word}». Произнеси его ещё раз с числом (от 0 до ${max}) или исправь вручную.`);
    } else patch[key] = String(Math.round(value * 1000) / 1000);
  }
  return { patch, warnings: [...new Set(warnings)] };
}

export interface VoiceSpeechResult { isFinal: boolean; 0: { transcript: string } }
/** Web Speech results are cumulative within one attempt, not text to append
 * on every event. Preserve the latest interim hypothesis for explicit review.
 */
export function readVoiceResults(prefix: string, results: { length: number; [index: number]: VoiceSpeechResult }) {
  const final: string[] = [], partial: string[] = [];
  for (let i = 0; i < results.length; i++) (results[i].isFinal ? final : partial).push(results[i][0].transcript);
  const finalText = [prefix, ...final].filter(Boolean).join(" ").slice(0, 10000);
  return { finalText, visible: [finalText, ...partial].filter(Boolean).join(" ").slice(0, 10000), hasInterim: partial.length > 0 };
}
