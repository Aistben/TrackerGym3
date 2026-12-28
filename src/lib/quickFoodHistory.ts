import type { AppState, Meal, MealEntry, Product } from "./types";
import { normalizeText } from "./search";
import { validDate, validEntry } from "./validation";
import { quickFoodCandidates, type QuickFoodLine } from "./quickFood";

export const quickAliasKey = (line: QuickFoodLine) => `${line.preparation ?? "any"}:${line.query}`;
const fingerprint = (p: Pick<Product, "name" | "kcal" | "protein" | "fat" | "carbs">) => JSON.stringify([normalizeText(p.name), p.kcal, p.protein, p.fat, p.carbs]);
export const historicalProductId = (entry: MealEntry) => `history:${fingerprint(entry)}`;
export function entryMatchesProduct(entry: MealEntry, product: Product): boolean {
  return entry.productId === product.id || fingerprint(entry) === fingerprint(product);
}

/** Recover immutable per-100g snapshots even if the original card has been deleted. */
export function quickFoodProductPool(products: Product[], history: Meal[]): Product[] {
  const pool = [...products];
  const ids = new Set(products.map((p) => p.id));
  const fingerprints = new Set(products.map(fingerprint));
  for (const meal of [...history].sort((a, b) => b.date.localeCompare(a.date))) {
    for (const entry of meal.entries) {
      if ((entry.productId && ids.has(entry.productId)) || fingerprints.has(fingerprint(entry))) continue;
      const product: Product = { ...entry, id: historicalProductId(entry), source: "user", createdAt: `${meal.date}T00:00:00.000Z`, brand: "Из истории питания" };
      pool.push(product); ids.add(product.id); fingerprints.add(fingerprint(entry));
    }
  }
  return pool;
}

/** History changes ranking, never bypasses explicit dry/cooked restrictions. */
export function historyFoodCandidates(line: QuickFoodLine, products: Product[], history: Meal[], recentIds: string[], aliases: Record<string, string>): Product[] {
  const remembered = products.find((p) => p.id === aliases[quickAliasKey(line)]);
  // A learned generic name (e.g. каша -> Геркулес) may differ completely from the card.
  const allowed = remembered && quickFoodCandidates({ ...line, query: normalizeText(remembered.name) }, [remembered]).length ? remembered : null;
  let matches = quickFoodCandidates(line, products);
  if (line.query === "каша" && !allowed) {
    // Explicit, narrow synonym, not arbitrary porridge or unrelated food.
    const oats = products.filter((p) => /геркулес|овсян|овсяные/.test(normalizeText(p.name)));
    matches = [...quickFoodCandidates({ ...line, query: "геркулес" }, oats), ...quickFoodCandidates({ ...line, query: "овсяные" }, oats)];
  }
  if (allowed) matches.unshift(allowed);
  matches = [...new Map(matches.map((p) => [p.id, p])).values()];
  const score = (p: Product) => {
    const uses = history.filter((meal) => meal.entries.some((entry) => entryMatchesProduct(entry, p)));
    const last = uses.reduce((date, meal) => meal.date > date ? meal.date : date, "");
    const recent = recentIds.indexOf(p.id);
    return { remembered: p.id === allowed?.id ? 1 : 0, last, count: uses.length, recent: recent < 0 ? 99999 : recent };
  };
  const ranks = new Map(matches.map((p) => [p.id, score(p)]));
  return matches.sort((a, b) => {
    const x = ranks.get(a.id)!, y = ranks.get(b.id)!;
    return y.remembered - x.remembered || y.last.localeCompare(x.last) || y.count - x.count || x.recent - y.recent;
  });
}

export interface FoodDestination { key: string; mealId?: string; title: string; time: string; fromHistory?: boolean; historyGroup?: string }
export interface FoodAllocation { destination: FoodDestination; entries: MealEntry[] }
const titleKey = (title: string) => normalizeText(title || "Приём пищи");
// Unnamed diary cards must not collapse breakfast and dinner into one destination.
const mealGroup = (meal: Pick<Meal, "title" | "time">) => {
  const title = titleKey(meal.title);
  return /^(прием|прием пищи|еда)$/.test(title) ? `${title}:slot-${Math.floor(Number(meal.time.slice(0, 2)) / 4)}` : title;
};
export function historyDestinations(current: Meal[], history: Meal[]): FoodDestination[] {
  const destinations: FoodDestination[] = current.map((meal) => ({ key: meal.id, mealId: meal.id, title: meal.title || "Приём пищи", time: meal.time, historyGroup: mealGroup(meal) }));
  const titles = new Set(destinations.map((d) => d.historyGroup));
  const past = [...history].filter((m) => m.entries.length).sort((a, b) => b.date.localeCompare(a.date));
  for (const meal of past) {
    const key = mealGroup(meal);
    if (titles.has(key)) continue;
    titles.add(key);
    const times = past.filter((m) => mealGroup(m) === key && /^\d{2}:\d{2}$/.test(m.time)).slice(0, 30).map((m) => m.time).sort();
    destinations.push({ key: `suggested:${key}`, title: meal.title || "Приём пищи", time: times[Math.floor(times.length / 2)] ?? "12:00", fromHistory: true, historyGroup: key });
  }
  if (!destinations.length) destinations.push({ key: "new", title: "Приём пищи", time: "12:00" });
  return destinations.sort((a, b) => a.time.localeCompare(b.time));
}
export function suggestDestination(product: Product, destinations: FoodDestination[], history: Meal[]): string {
  const match = [...history].sort((a, b) => b.date.localeCompare(a.date)).find((m) => m.entries.some((e) => entryMatchesProduct(e, product)));
  return (match && destinations.find((d) => d.historyGroup === mealGroup(match)))?.key ?? destinations[0].key;
}

/** Single immutable transaction. Only confirmed rows are learned; past days never change. */
export function applyQuickFoodPlan(state: AppState, date: string, allocations: FoodAllocation[], aliases: Record<string, string>, makeId: () => string): AppState {
  if (!validDate(date) || !allocations.length || allocations.some((a) => !a.entries.length || !a.entries.every(validEntry) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.destination.time) || !a.destination.title.trim() || (a.destination.mealId && !state.meals.some((m) => m.id === a.destination.mealId && m.date === date)))) return state;
  const meals = state.meals.map((m) => ({ ...m, entries: [...m.entries] }));
  const products = [...state.products];
  for (const { destination, entries } of allocations) {
    let meal = destination.mealId ? meals.find((m) => m.id === destination.mealId)! : undefined;
    if (!meal) { meal = { id: makeId(), date, title: destination.title.trim(), time: destination.time, entries: [] }; meals.push(meal); }
    // Existing meal title/time stay unchanged. New destinations use the confirmed preview.
    meal.entries.push(...entries.map((e) => ({ ...e, id: makeId() })));
    for (const e of entries) if (e.productId?.startsWith("history:") && !products.some((p) => p.id === e.productId)) {
      products.push({ ...e, id: e.productId, source: "user", createdAt: `${date}T00:00:00.000Z`, brand: "Из истории питания" });
    }
  }
  const ids = allocations.flatMap((a) => a.entries.flatMap((e) => e.productId ? [e.productId] : []));
  return { ...state, meals, products, quickFoodAliases: Object.fromEntries(Object.entries({ ...state.quickFoodAliases, ...aliases }).slice(-500)), recentProductIds: [...new Set([...ids, ...state.recentProductIds])].slice(0, 40) };
}
