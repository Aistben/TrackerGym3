import { useMemo, useRef, useState } from "react";
import type { Meal, MealEntry, Product } from "../lib/types";
import { parseQuickFood, parseQuickFoodLine, quickFoodCandidates, quickFoodEntry, type QuickFoodLine } from "../lib/quickFood";
import { round, sumTotals } from "../lib/nutrition";
import { uid } from "../lib/storage";
import { Btn, Field } from "./ui";

type Resolved = { line: QuickFoodLine; candidates: Product[]; selected: string };
export default function QuickFood({ products, meals, initialMealId, initialText = "", onAdd, onClose }: {
  products: Product[]; meals: Meal[]; initialMealId?: string; initialText?: string;
  onAdd: (mealId: string, entries: MealEntry[]) => void; onClose: () => void;
}) {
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
  const ready = !!rows?.length && rows.length === confirmed.length && meals.some((meal) => meal.id === mealId);

  const invalidRows = (rows ?? []).flatMap((row, index) =>
    row.line.error || !products.some((p) => p.id === row.selected) ? [index + 1] : []);
  function replaceRows(next: Resolved[]) {
    setRows(next);
    setText(next.map((row) => row.line.text).join("\n"));
  }
  function editRow(index: number, value: string) {
    if (!rows) return;
    const line = parseQuickFoodLine(value);
    const candidates = quickFoodCandidates(line, products);
    replaceRows(rows.map((row, i) => i === index ? { line, candidates,
      selected: candidates.some((p) => p.id === row.selected) ? row.selected : candidates.length === 1 ? candidates[0].id : "" } : row));
  }
  function recognize() {
    if (text.length > 10000) { setError("Слишком много текста. Разбей запись на части до 10 000 символов."); return; }
    const parsed = parseQuickFood(text);
    if (!parsed.length || parsed.length > 50) { setError("Введи от 1 до 50 строк с продуктами."); return; }
    setError(null);
    setRows(parsed.map((line) => {
      const candidates = quickFoodCandidates(line, products);
      return { line, candidates, selected: candidates.length === 1 ? candidates[0].id : "" };
    }));
  }
  return <div className="space-y-3" data-no-swipe>
    <p className="text-xs leading-relaxed text-mute">Один продукт на строку: название и вес. Без единиц — граммы. Крупы и бобовые без уточнения считаются сухими; «вар», «варёный», «отварной» — готовыми.</p>
    <Field label="Питание текстом">
      <textarea className="field min-h-28" rows={4} maxLength={10001} value={text}
        placeholder={"Горох 400\nРис вар 200\nТворог 5% 150"}
        onChange={(event) => { setText(event.target.value); setRows(null); setError(null); }} />
    </Field>
    <Btn className="w-full" disabled={!text.trim()} onClick={recognize}>Распознать продукты</Btn>
    {error && <p role="alert" className="text-xs text-warn">{error}</p>}
    {rows && <>
      <Field label="Добавить в приём">
        <select className="field compact" value={mealId} onChange={(event) => setMealId(event.target.value)}>
          {!meals.length && <option value="">Сначала создай приём пищи</option>}
          {meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.time} · {meal.title || "Приём пищи"}</option>)}
        </select>
      </Field>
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
          {row.line.error ? <p role="alert" className="text-xs text-warn">{row.line.error}</p> : <>
            <p className="text-[11px] text-mute">{row.line.grams} г{row.line.preparation === "dry" ? " · сухой продукт" : row.line.preparation === "cooked" ? " · варёный / готовый продукт" : ""}</p>
            {!row.candidates.length ? <p className="text-xs text-warn">Подходящий продукт не найден в базе. Уточни название или создай карточку через обычное добавление.</p> :
              <label className="block text-xs text-mute">Продукт из базы
                <select className="field compact mt-1" value={row.selected} onChange={(event) => setRows((current) => current!.map((item, i) => i === index ? { ...item, selected: event.target.value } : item))}>
                  <option value="">Выбери подходящий вариант</option>
                  {row.candidates.map((p) => <option key={p.id} value={p.id}>{p.name}{p.brand && p.brand !== "базовый продукт" ? ` · ${p.brand}` : ""} · {p.kcal} ккал/100 г</option>)}
                </select>
              </label>}
            {t && <p className="text-xs leading-relaxed">{round(t.kcal)} ккал · <span className="text-acc2">Б {round(t.protein, 1)}</span> · <span className="text-warn">Ж {round(t.fat, 1)}</span> · <span className="text-acc">У {round(t.carbs, 1)}</span></p>}
          </>}
        </div>;
      })}
      <div className="rounded-xl border border-line p-3 text-sm" aria-live="polite">Итого выбранных: {round(totals.kcal)} ккал · Б {round(totals.protein, 1)} г · Ж {round(totals.fat, 1)} г · У {round(totals.carbs, 1)} г</div>
      <p className="text-[11px] leading-relaxed text-mute">Проверь карточки и граммовки. Счётчики дня изменятся только после подтверждения. До этого текст не считается съеденным.</p>
      {!ready && <p role="status" className="text-xs leading-relaxed text-warn">
        {!rows.length ? "Нет продуктов для добавления. Введи текст и распознай продукты снова." : invalidRows.length
          ? `Добавление пока недоступно. Проверь строки: ${invalidRows.join(", ")}. Исправь название и вес, выбери карточку или удали лишнюю строку.`
          : "Выбери существующий приём пищи. Если их нет — сначала создай приём."}
      </p>}
      <Btn className="w-full" disabled={!ready} onClick={() => {
        if (!ready || submitted.current) return;
        submitted.current = true;
        onAdd(mealId, confirmed.map((entry) => ({ ...entry, id: uid() })));
        onClose();
      }}>Добавить в приём</Btn>
    </>}
  </div>;
}
