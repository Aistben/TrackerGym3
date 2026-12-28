import type { AppState, MealEntry, Product } from "./types";
import { editDistance, normalizeText, searchProducts } from "./search";

export type FoodPreparation = "dry" | "cooked" | null;
export interface QuickFoodLine {
  text: string;
  query: string;
  grams: number;
  preparation: FoodPreparation;
  error?: string;
}
const cookedWords = new Set(["вар", "варен", "вареный", "вареная", "вареное", "вареные", "варенный", "варенная", "варенное", "варенные", "отварной", "отварная", "отварное", "отварные", "отв", "готовый", "готовая", "готовое", "готовые", "товареный", "товаренный"]);
const isCooked = (word: string) => cookedWords.has(word) || (/^(вар|отвар|товар|готов)/.test(word) && [...cookedWords].some((known) => editDistance(word, known) <= 1));
const isDry = (word: string) => /^(сухой|сухая|сухое|сухие|сух|сухом)$/.test(word);
const aliases: Record<string, string> = { овсянка: "овсяные хлопья", греча: "гречка", макарошки: "макароны" };
const isDryFamily = (words: string[]) => words.some((word) => /^(горох|рис|гречка|греча|овсянка|овсяные|геркулес|макароны|макарошки|булгур|киноа|чечевица|фасоль|перловка)$/.test(word));

/** One line = name + amount, grams by default. No silent numbers from product names. */
export function parseQuickFoodLine(text: string): QuickFoodLine {
  const base: QuickFoodLine = { text, query: "", grams: 0, preparation: null };
  // Accept ordinary pasted lists and name/weight separators, not just plain spaces.
  const input = text.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/u, "")
    .replace(/\s*[:：]\s*/gu, " ")
    .replace(/\s+[–—-]\s+(?=\d)/gu, " ")
    .replace(/[.,]\s*$/u, "");
  let match = input.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(кг|килограмм(?:а|ов)?|г|гр\.?|грамм(?:а|ов)?)?\s*$/iu);
  if (!match) {
    const leading = input.match(/^(\d+(?:[.,]\d+)?)\s*(кг|килограмм(?:а|ов)?|г|гр\.?|грамм(?:а|ов)?)?\s+(.+)$/iu);
    if (leading) match = [leading[0], leading[3], leading[1], leading[2]] as RegExpMatchArray;
  }
  if (!match) return { ...base, error: "Не удалось прочитать название и вес в этой строке. Укажи вес в граммах до или после названия." };
  if (/[-−+]\s*$/.test(match[1])) return { ...base, error: "Укажи положительный вес без знака" };
  const grams = Number(match[2].replace(",", ".")) * (/^(кг|килограмм)/i.test(match[3] ?? "") ? 1000 : 1);
  if (!Number.isFinite(grams) || Math.round(grams * 100) <= 0 || grams > 10000) return { ...base, error: "Вес должен быть больше 0 и не больше 10 000 г" };
  const words = normalizeText(match[1]).split(" ");
  const cooked = words.some(isCooked);
  const dry = words.some(isDry);
  if (cooked && dry) return { ...base, error: "Уточни: сухой или варёный продукт?" };
  const preparation: FoodPreparation = cooked ? "cooked" : dry || isDryFamily(words) ? "dry" : null;
  const nameWords = words.filter((word) => !isCooked(word) && !isDry(word));
  const query = nameWords.map((word) => aliases[word] ?? word).join(" ");
  if (!query || !/[а-яa-z]/i.test(query)) return { ...base, error: "Не найдено название продукта" };
  return { text, query, grams: Math.round(grams * 100) / 100, preparation };
}

/** Only whole weekday headings; never drop a food line that merely contains one. */
export function isWeekdayHeading(text: string): boolean {
  const words = normalizeText(text).split(" ");
  const days = new Set(["пн", "вт", "ср", "чт", "пт", "сб", "вс", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"]);
  return words.length > 0 && words.every((word) => days.has(word));
}

/** Whole pasted headings only: never ignore a product just for containing a
 * time-of-day word, and never interpret an arbitrary missing weight as a heading.
 */
export function isQuickFoodHeading(text: string): boolean {
  const heading = text.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s*)/u, "")
    .replace(/\b\d{1,2}[:.]\d{2}\b/gu, " ");
  const normalized = normalizeText(heading);
  if (isWeekdayHeading(heading)) return true;
  if (/^[^\p{L}\p{N}]*([01]?\d|2[0-3])[:.][0-5]\d[^\p{L}\p{N}]*$/u.test(text.trim())) return true;
  const labels = new Set(["пн", "вт", "ср", "чт", "пт", "сб", "вс", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье", "утро", "вечер", "день", "ночь", "завтрак", "обед", "ужин", "полдник", "перекус"]);
  if (normalized && normalized.split(" ").every((word) => labels.has(word))) return true;
  return /^(утро|утром|день|днем|вечер|вечером|ночь|ночью|завтрак|второй завтрак|обед|полдник|ужин|второй ужин|перекус|перед сном|до тренировки|после тренировки)$/.test(normalized);
}

/** Ignore formatting controls, empty list bullets and whole meal/day headings.
 * A comma remains part of a decimal amount, never a product separator.
 */
export function parseQuickFood(text: string): QuickFoodLine[] {
  return text.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .split(/[\r\n\u2028\u2029;]+/u)
    .map((line) => line.replace(/[\u2800\u3164]/gu, " ").trim())
    .filter((line) => line && !/^(?:\d+[.)]\s*)?[-–—_=*•·‣▪▫●○◦\s\uFE0F]*$/u.test(line) && !isQuickFoodHeading(line))
    .map(parseQuickFoodLine);
}

export function quickFoodCandidates(line: QuickFoodLine, products: Product[]): Product[] {
  if (line.error) return [];
  const eligible = products.filter((product) => {
    const words = normalizeText(product.name).split(" ");
    const cooked = words.some(isCooked);
    if (line.preparation === "cooked") return cooked;
    if (line.preparation === "dry") return !cooked && !words.some((word) => /^(консерв|зелен|зелён|суп|пюре|каша|каши|жарен|тушен)/.test(word));
    return true;
  });
  // Cooked oats/buckwheat may be called porridge, not flakes/grain.
  const query = line.preparation === "cooked" ? ({ "овсяные хлопья": "овсяная", "гречка": "гречневая" }[line.query] ?? line.query) : line.query;
  // Do not auto-pick a partial result (e.g. an unrelated food sharing one word).
  const tokens = query.split(" ");
  return searchProducts(eligible, query, eligible.length).items.filter((product) => {
    const words = normalizeText(`${product.name} ${product.brand ?? ""}`).split(" ");
    return tokens.every((token) => words.some((word) => word === token ||
      (token.length >= 3 && word.startsWith(token)) || (token.length >= 4 && editDistance(token, word) <= 1)));
  });
}

export function quickFoodEntry(product: Product, grams: number, id: string): MealEntry {
  return { id, productId: product.id, name: product.name, grams,
    kcal: product.kcal, protein: product.protein, fat: product.fat, carbs: product.carbs };
}

/** One atomic state update: all confirmed rows added once, only to the selected meal. */
export function addQuickFoodEntries(state: AppState, mealId: string, entries: MealEntry[]): AppState {
  if (!state.meals.some((meal) => meal.id === mealId) || !entries.length) return state;
  const ids = entries.flatMap((entry) => entry.productId ? [entry.productId] : []);
  return { ...state,
    meals: state.meals.map((meal) => meal.id === mealId ? { ...meal, entries: [...meal.entries, ...entries] } : meal),
    recentProductIds: [...new Set([...ids, ...state.recentProductIds])].slice(0, 40),
  };
}
