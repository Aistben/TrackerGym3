import type { CSSProperties } from "react";
import type { Targets } from "../lib/types";
import { round } from "../lib/nutrition";
import { Bar, Ring } from "./ui";

export function AppIcon({ name, size = 18 }: { name: "copy" | "note" | "plus" | "lock" | "check" | "trend"; size?: number }) {
  const paths = {
    copy: <><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
    note: <><path d="M14 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9" /><path d="m10 14 1-4 8-8 3 3-8 8-4 1Z" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    lock: <><rect x="5" y="10" width="14" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    trend: <><path d="M3 17 9 11l4 4 8-10M15 5h6v6" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="app-icon">{paths[name]}</svg>;
}

type Totals = { kcal: number; protein: number; fat: number; carbs: number };
/** Presentation only: the same day totals and target values as the diary/export. */
export function NutritionSummary({ totals, targets }: { totals: Totals; targets: Targets }) {
  const remaining = targets.calories - totals.kcal;
  return <section className="card nutrition-summary" aria-label="Питание за день">
    <div className="nutrition-overview">
      <div className="nutrition-ring"><Ring value={totals.kcal} max={targets.calories} label={round(totals.kcal)} sub="ккал съедено" size={144} stroke={9} /></div>
      <div className="nutrition-balance">
        <p className="eyebrow">Баланс дня</p>
        <div className={`nutrition-remaining ${remaining < 0 ? "text-warn" : "text-ink"}`}>{round(Math.abs(remaining))}<span> ккал</span></div>
        <p className="text-xs text-mute">{remaining < 0 ? "сверх нормы" : "осталось до нормы"}</p>
        <p className="mt-2 text-[11px] text-mute">Норма · {targets.calories} ккал</p>
      </div>
    </div>
    <div className="nutrition-macros">
      {([
        ["Белки", totals.protein, targets.protein, "var(--color-acc2)"],
        ["Жиры", totals.fat, targets.fat, "var(--color-warn)"],
        ["Углеводы", totals.carbs, targets.carbs, "var(--color-acc)"],
      ] as const).map(([label, value, max, color]) => <div key={label} className="nutrition-macro" style={{ "--macro-color": color } as CSSProperties}>
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-mute"><span className="macro-dot" />{label}</div>
        <div className="mb-2 whitespace-nowrap text-sm font-semibold tabular-nums">{round(value)}<span className="text-[10px] font-normal text-mute"> / {max} г</span></div>
        <Bar value={value} max={max} color={color} />
      </div>)}
    </div>
  </section>;
}
