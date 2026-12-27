import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { usePersistentState } from "./lib/storage";
import { computeTargets, currentWeight, today } from "./lib/nutrition";
import Onboarding from "./components/Onboarding";
import DayView from "./components/DayView";
const Progress = lazy(() => import("./components/Progress"));
const KnowledgeView = lazy(() => import("./components/KnowledgeView"));
import ProfileView from "./components/ProfileView";

type Tab = "day" | "progress" | "knowledge" | "profile";

function IconDiary({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H18a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 19.5v-15Z" />
      <path d="M5 17.5h14" />
      <path d="M9 7.5h6M9 11h4" />
    </svg>
  );
}

function IconProgress({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19h16" />
      <path d="M4 15.5 9.5 10l3.5 3.5L20 6" />
      <path d="M20 10V6h-4" />
    </svg>
  );
}

function IconProfile({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8.5" r="3.6" />
      <path d="M4.8 20c.9-3.6 3.7-5.5 7.2-5.5s6.3 1.9 7.2 5.5" />
    </svg>
  );
}

function IconKnowledge({ active }: { active: boolean }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5.5C9.5 3.5 6 3 3 4v15c3-1 6.5-.5 9 1.5 2.5-2 6-2.5 9-1.5V4c-3-1-6.5-.5-9 1.5Z" />
    <path d="M12 5.5v15M6 8h3M6 11h3M15 8h3M15 11h3" />
  </svg>;
}

const TABS: { key: Tab; icon: (p: { active: boolean }) => React.ReactElement; label: string }[] = [
  { key: "day", icon: IconDiary, label: "Дневник" },
  { key: "progress", icon: IconProgress, label: "Прогресс" },
  { key: "knowledge", icon: IconKnowledge, label: "База знаний" },
  { key: "profile", icon: IconProfile, label: "Профиль" },
];

export default function App() {
  const [state, setState, storageWarning] = usePersistentState();
  const [tab, setTab] = useState<Tab>("day");
  const [date, setDate] = useState(today());
  // A long open article must not leave the next screen scrolled past its header.
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  const weight = useMemo(() => (state.profile ? currentWeight(state.profile, state.weights) : 0), [state.profile, state.weights]);

  const targets = useMemo(
    () => (state.profile ? computeTargets(state.profile, weight) : null),
    [state.profile, weight],
  );

  // Все хуки вызываются до раннего возврата на онбординг, чтобы не менять
  // их порядок после появления профиля.
  if (!state.profile || !targets) {
    return (
      <>
      {storageWarning && <p role="alert" className="m-4 rounded-xl bg-red-950 p-4 text-white">{storageWarning}</p>}
      <Onboarding
        onDone={(profile) =>
          setState((s) => ({ ...s, profile, weights: [{ date: today(), weight: profile.startWeight }] }))
        }
      />
      </>
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-lg px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {storageWarning && <p role="alert" className="mb-4 rounded-xl bg-red-950 p-4 text-white">{storageWarning}</p>}
      {tab === "day" && (
        <DayView
          state={state}
          setState={setState}
          targets={targets}
          date={date}
          setDate={setDate}
        />
      )}
      {tab === "progress" && (
        <Suspense fallback={<p role="status">Загрузка графика…</p>}>
          <Progress state={state} setState={setState} targets={targets} currentWeight={weight} />
        </Suspense>
      )}
      {tab === "knowledge" && (
        <Suspense fallback={<p role="status">Загрузка базы знаний…</p>}>
          <KnowledgeView />
        </Suspense>
      )}
      {tab === "profile" && (
        <ProfileView state={state} setState={setState} targets={targets} currentWeight={weight} />
      )}

      <nav
        aria-label="Основная навигация"
        data-bottom-nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-violet-300/10 bg-[#191823]/95 shadow-[0_-4px_16px_rgba(8,8,16,0.2)] backdrop-blur-xl"
      >
        <div className="bottom-nav-inner mx-auto flex max-w-lg gap-2 px-3 py-2">
          {TABS.map((t) => {
            const isActive = tab === t.key;
            const Icon = t.icon;
            return (
              <button
                type="button"
                key={t.key}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setTab(t.key)}
                className={`relative flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] transition-all duration-200 active:scale-[0.97] ${
                  isActive
                    ? "bg-violet-400/10 text-violet-100 ring-1 ring-violet-200/15"
                    : "text-mute hover:bg-white/5 hover:text-white"
                }`}
              >
                <span
                  className={`grid h-7 w-12 place-items-center rounded-xl transition-all duration-200 ${
                    isActive ? "bg-violet-300/10 text-violet-100" : "text-mute/80"
                  }`}
                >
                  <Icon active={isActive} />
                </span>
                <span className={`bottom-nav-label ${isActive ? "font-semibold text-violet-100" : "font-medium text-mute"}`}>{t.label}</span>

              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
