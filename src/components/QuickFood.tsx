import { useMemo, useRef, useState } from "react";
import type { Meal, Product } from "../lib/types";
import { parseQuickFood, parseQuickFoodLine, quickFoodEntry, type QuickFoodLine } from "../lib/quickFood";
import { round, sumTotals } from "../lib/nutrition";
import { historyFoodCandidates, historyDestinations, quickFoodProductPool, quickAliasKey, suggestDestination, type FoodAllocation, type FoodDestination } from "../lib/quickFoodHistory";
import { normalizeText } from "../lib/search";
import { Btn, Field } from "./ui";

type Resolved = { line: QuickFoodLine; candidates: Product[]; selected: string; destination: string; search?: string };
export default function QuickFood({ products: database, meals, history, date, recentIds, aliases, initialMealId, initialText = "", onAdd, onClose }: {
  products: Product[]; meals: Meal[]; history: Meal[]; date: string; recentIds: string[]; aliases: Record<string, string>; initialMealId?: string; initialText?: string;
  onAdd: (allocations: FoodAllocation[], aliases: Record<string, string>) => void; onClose: () => void;
}) {
  const past = useMemo(() => history.filter((m) => m.date < date), [history, date]);
  const products = useMemo(() => quickFoodProductPool(database, past), [database, past]);
  const [destinations, setDestinations] = useState<FoodDestination[]>(() => historyDestinations(meals, history.filter((m) => m.date < date)));
  const [distribute, setDistribute] = useState(!initialMealId);
  const candidatesFor = (line: QuickFoodLine) => historyFoodCandidates(line, products, past, recentIds, aliases);
  const choose = (line: QuickFoodLine, candidates: Product[]) => {
    const remembered = candidates.find((p) => p.id === aliases[quickAliasKey(line)]);
    return remembered?.id ?? (candidates.length === 1 ? candidates[0].id : "");
  };
  const [text, setText] = useState(initialText);
  const [rows, setRows] = useState<Resolved[] | null>(null);
  const [mealId, setMealId] = useState(initialMealId ?? meals[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  const confirmed = useMemo(() => (rows ?? []).flatMap((row) => {
    const product = products.find((p) => p.id === row.selected);
    return product && !row.line.error ? [quickFoodEntry(product, row.line.grams, "preview")] : [];
  }), [rows, products]);
  const totals = sumTotals(confirmed);
  const activeDestinations = destinations.filter((d) => rows?.some((row) => (distribute ? row.destination : mealId) === d.key));
  const ready = !!rows?.length && rows.length === confirmed.length && rows.every((row) => destinations.some((d) => d.key === (distribute ? row.destination : mealId))) && activeDestinations.every((d) => d.title.trim() && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time));

  const invalidRows = (rows ?? []).flatMap((row, index) =>
    row.line.error || !products.some((p) => p.id === row.selected) ? [index + 1] : []);
  function replaceRows(next: Resolved[]) {
    setRows(next);
    setText(next.map((row) => row.line.text).join("\n"));
  }
  function editRow(index: number, value: string) {
    if (!rows) return;
    const line = parseQuickFoodLine(value);
    const candidates = candidatesFor(line);
    replaceRows(rows.map((row, i) => i === index ? { ...row, line, candidates, search: "",
      selected: candidates.some((p) => p.id === row.selected) ? row.selected : choose(line, candidates) } : row));
  }
  function recognize() {
    if (text.length > 10000) { setError("Слишком много текста. Разбей запись на части до 10 000 символов."); return; }
    const parsed = parseQuickFood(text);
    if (!parsed.length || parsed.length > 50) { setError("Введи от 1 до 50 строк с продуктами."); return; }
    setError(null);
    setRows(parsed.map((line) => {
      const candidates = candidatesFor(line);
      const selected = choose(line, candidates);
      const product = products.find((p) => p.id === selected) ?? candidates[0];
      return { line, candidates, selected, destination: product ? suggestDestination(product, destinations, past) : destinations[0].key };
    }));
  }
  return <div className="space-y-3" data-no-swipe>
    <p className="text-xs leading-relaxed text-mute">Один продукт на строку: «филе 200» или «200 филе». Пустые строки, маркеры и отдельные заголовки дней и приёмов («пн», «утро», «вечер») пропускаются. Без единиц — граммы. Крупы и бобовые без уточнения считаются сухими; «вар», «варёный», «отварной» — готовыми.</p>
    <Field label="Питание текстом">
      <textarea className="field min-h-28" rows={4} maxLength={10001} value={text}
        placeholder={"Горох 400\nРис вар 200\nТворог 5% 150"}
        onChange={(event) => { setText(event.target.value); setRows(null); setError(null); }} />
    </Field>
    <Btn className="w-full" disabled={!text.trim()} onClick={recognize}>Распознать продукты</Btn>
    {error && <p role="alert" className="text-xs text-warn">{error}</p>}
    {rows && <>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={distribute} onChange={(event) => setDistribute(event.target.checked)} />Распределить по приёмам из истории</label>
      <p className="text-xs text-mute">Ранее использованные продукты выше в списке. Подтверждённый выбор для этого названия запоминается. Время из истории — предположение: проверь перед добавлением.</p>
      {!distribute && <Field label="Добавить в приём">
        <select className="field compact" value={mealId} onChange={(event) => setMealId(event.target.value)}>
          <option value="">Выбери приём</option>
          {destinations.map((d) => <option key={d.key} value={d.key}>{d.time} · {d.title}{!d.mealId ? " (новый)" : ""}</option>)}
        </select>
      </Field>}
      {rows.map((row, index) => {
        const picked = products.find((p) => p.id === row.selected);
        const t = picked ? sumTotals([quickFoodEntry(picked, row.line.grams, "preview")]) : null;
        return <div key={index} className="rounded-xl border border-line bg-panel2/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-mute">Строка {index + 1}</span>
            <button type="button" className="min-h-10 px-2 text-xs text-mute underline" aria-label={`Удалить строку ${index + 1}`} onClick={() => replaceRows(rows.filter((_, i) => i !== index))}>Удалить</button>
          </div>
          <Field label={`Название и вес — строка ${index + 1}`}>
            <input className="field compact" value={row.line.text} maxLength={10000} onChange={(event) => editRow(index, event.target.value)} />
          </Field>
          {!row.line.error && <Field label={`Найти другую карточку — строка ${index + 1}`}><input type="search" className="field compact" value={row.search ?? ""} placeholder="Поиск по всей базе и истории" onChange={(event) => {
            const value = event.target.value;
            const candidates = candidatesFor({ ...row.line, query: value.trim() ? normalizeText(value) : row.line.query });
            setRows((current) => current!.map((item, i) => i === index ? { ...item, search: value, candidates, selected: candidates.some((p) => p.id === item.selected) ? item.selected : "" } : item));
          }} /></Field>}
          {row.line.error ? <p role="alert" className="text-xs text-warn">{row.line.error}</p> : <>
            <p className="text-[11px] text-mute">{row.line.grams} г{row.line.preparation === "dry" ? " · сухой продукт" : row.line.preparation === "cooked" ? " · варёный / готовый продукт" : ""}</p>
            {!row.candidates.length ? <p className="text-xs text-warn">Подходящий продукт не найден в базе. Уточни название или создай карточку через обычное добавление.</p> :
              <label className="block text-xs text-mute">Продукт из базы
                <select className="field compact mt-1" value={row.selected} onChange={(event) => { const selected = event.target.value; const product = products.find((p) => p.id === selected); setRows((current) => current!.map((item, i) => i === index ? { ...item, selected, destination: product ? suggestDestination(product, destinations, past) : item.destination } : item)); }}>
                  <option value="">Выбери подходящий вариант</option>
                  {row.candidates.map((p) => <option key={p.id} value={p.id}>{p.name}{p.brand && p.brand !== "базовый продукт" ? ` · ${p.brand}` : ""} · {p.kcal} ккал/100 г</option>)}
                </select>
              </label>}
            {distribute && <Field label={`Приём для строки ${index + 1}`}><select className="field compact" value={row.destination} onChange={(event) => { const value = event.target.value; setRows((current) => current!.map((item, i) => i === index ? { ...item, destination: value } : item)); }}>{destinations.map((d) => <option key={d.key} value={d.key}>{d.time} · {d.title}{!d.mealId ? " (новый)" : ""}</option>)}</select></Field>}
            {row.selected && aliases[quickAliasKey(row.line)] === row.selected && <p className="text-[11px] text-acc2">Твой запомненный выбор · можно изменить</p>}
            {t && <p className="text-xs leading-relaxed">{round(t.kcal)} ккал · <span className="text-acc2">Б {round(t.protein, 1)}</span> · <span className="text-warn">Ж {round(t.fat, 1)}</span> · <span className="text-acc">У {round(t.carbs, 1)}</span></p>}
          </>}
        </div>;
      })}
      <button type="button" className="min-h-10 text-xs text-acc2 underline" onClick={() => { const key = `manual:${destinations.length}`; setDestinations((current) => [...current, { key, title: "Новый приём", time: "12:00" }]); }}>Добавить вариант приёма</button>
      <section className="space-y-3" aria-label="Предпросмотр приёмов">
        <h3 className="text-sm font-semibold">Будет добавлено по приёмам</h3>
        {activeDestinations.map((d) => <div key={d.key} className="rounded-xl border border-line p-3 space-y-2">
          <p className="text-xs text-mute">{d.mealId ? "Существующий приём — время не изменится" : d.fromHistory ? "Новый приём · примерное время из истории" : "Новый приём · время по умолчанию, уточни"}</p>
          <Field label={`Название приёма ${d.title}`}><input className="field compact" value={d.title} disabled={!!d.mealId} onChange={(event) => setDestinations((current) => current.map((item) => item.key === d.key ? { ...item, title: event.target.value } : item))} /></Field>
          <Field label={`Время приёма ${d.title}`}><input type="time" className="field compact" value={d.time} disabled={!!d.mealId} onChange={(event) => setDestinations((current) => current.map((item) => item.key === d.key ? { ...item, time: event.target.value } : item))} /></Field>
          <ul className="text-xs text-mute space-y-1">{rows.filter((row) => (distribute ? row.destination : mealId) === d.key).map((row, i) => <li key={i}>{products.find((p) => p.id === row.selected)?.name ?? row.line.text} · {row.line.grams} г</li>)}</ul>
        </div>)}
      </section>
      <div className="rounded-xl border border-line p-3 text-sm" aria-live="polite">Итого выбранных: {round(totals.kcal)} ккал · Б {round(totals.protein, 1)} г · Ж {round(totals.fat, 1)} г · У {round(totals.carbs, 1)} г</div>
      <p className="text-[11px] leading-relaxed text-mute">Проверь карточки и граммовки. Счётчики дня изменятся только после подтверждения. До этого текст не считается съеденным.</p>
      {!ready && <p role="status" className="text-xs leading-relaxed text-warn">
        {!rows.length ? "Нет продуктов для добавления. Введи текст и распознай продукты снова." : invalidRows.length
          ? `Добавление пока недоступно. Проверь строки: ${invalidRows.join(", ")}. Исправь название и вес, выбери карточку или удали лишнюю строку.`
          : "Выбери приём для каждой строки, проверь его название и время."}
      </p>}
      <Btn className="w-full" disabled={!ready} onClick={() => {
        if (!ready || submitted.current) return;
        submitted.current = true;
        const learned = Object.fromEntries(rows!.map((row) => [quickAliasKey(row.line), row.selected]));
        onAdd(activeDestinations.map((destination) => ({ destination, entries: rows!.filter((row) => (distribute ? row.destination : mealId) === destination.key).map((row) => quickFoodEntry(products.find((p) => p.id === row.selected)!, row.line.grams, "pending")) })), learned);
        onClose();
      }}>Добавить в приём</Btn>
    </>}
  </div>;
}
