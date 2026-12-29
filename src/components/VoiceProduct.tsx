import { useEffect, useRef, useState } from "react";
import { parseVoiceProduct, type VoiceProductPatch } from "../lib/voiceProduct";
import { Btn } from "./ui";

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { results: { length: number; [index: number]: SpeechResult } };
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type VoiceWindow = Window & { AudioContext?: typeof AudioContext; SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition; webkitAudioContext?: typeof AudioContext };
const labels = [["name", "Название"], ["kcal", "Калории"], ["protein", "Белки, г"], ["fat", "Жиры, г"], ["carbs", "Углеводы, г"]] as const;
const messages: Record<string, string> = {
  "not-allowed": "Доступ к микрофону или распознаванию запрещён. Разреши его в настройках браузера либо заполни форму вручную.",
  "service-not-allowed": "Сервис распознавания недоступен в этом браузере. Можно заполнить продукт вручную.",
  "audio-capture": "Микрофон недоступен или занят другим приложением.",
  "network": "Ошибка соединения с сервисом распознавания. Проверь интернет или используй ручной ввод.",
  "no-speech": "Речь не обнаружена. Попробуй говорить ближе к микрофону.",
  "language-not-supported": "Браузер не поддерживает распознавание русской речи.",
};

export default function VoiceProduct({ initial, onPatch, onDone, onCancel }: {
  initial: VoiceProductPatch; onPatch: (patch: VoiceProductPatch) => void; onDone: () => void; onCancel: () => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "listening" | "stopping" | "stopped">("idle");
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const meter = useRef<HTMLDivElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const frame = useRef(0);
  const session = useRef(0);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPatchRef = useRef(onPatch); onPatchRef.current = onPatch;
  const result = parseVoiceProduct(text);
  const w = (typeof window === "undefined" ? {} : window) as VoiceWindow;
  const supported = typeof window !== "undefined" && !!(w.SpeechRecognition ?? w.webkitSpeechRecognition) && !!navigator.mediaDevices?.getUserMedia && !!(w.AudioContext ?? w.webkitAudioContext) && window.isSecureContext;
  const busy = phase === "starting" || phase === "listening" || phase === "stopping";

  function releaseMic() {
    cancelAnimationFrame(frame.current);
    if (timeout.current) clearTimeout(timeout.current);
    if (stopTimeout.current) clearTimeout(stopTimeout.current);
    stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
    if (audio.current) { void audio.current.close().catch(() => {}); audio.current = null; }
    meter.current?.querySelectorAll<HTMLElement>("span").forEach((bar) => { bar.style.height = "4px"; });
  }
  function destroy() {
    session.current++;
    const r = recognition.current; recognition.current = null;
    if (r) { r.onresult = null; r.onerror = null; r.onend = null; try { r.abort(); } catch { /* already ended */ } }
    releaseMic();
  }
  function stop() {
    if (phase !== "listening") return;
    setPhase("stopping");
    releaseMic();
    try { recognition.current?.stop(); } catch { destroy(); setPhase("stopped"); return; }
    // Some implementations never emit end after stop. Never leave recording stuck.
    stopTimeout.current = setTimeout(() => { destroy(); setPhase("stopped"); }, 3000);
  }
  useEffect(() => {
    const leave = () => { destroy(); setPhase("stopped"); };
    const hidden = () => { if (document.hidden) { destroy(); setPhase("stopped"); } };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", leave); destroy(); };
  }, []);

  async function start() {
    if (busy || !supported) return;
    destroy(); const token = session.current;
    setError(""); setText(""); setInterim(""); onPatchRef.current({}); setPhase("starting");
    try {
      const Context = w.AudioContext ?? w.webkitAudioContext!;
      // Create/resume in the user gesture, before the microphone permission await.
      const context = new Context(); audio.current = context;
      await context.resume();
      if (token !== session.current) return;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== session.current) { mic.getTracks().forEach((track) => track.stop()); return; }
      stream.current = mic;
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(mic).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (token !== session.current) return;
        analyser.getByteTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / data.length);
        meter.current?.querySelectorAll<HTMLElement>("span").forEach((bar, i) => {
          bar.style.height = `${4 + Math.min(1, rms * 7) * (20 + (1 - Math.abs(i - 8) / 9) * 36)}px`;
        });
        frame.current = requestAnimationFrame(tick);
      };
      tick();
      const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition!;
      const r = new Constructor(); recognition.current = r;
      r.lang = "ru-RU"; r.continuous = true; r.interimResults = true;
      r.onresult = (event) => {
        if (token !== session.current) return;
        const final: string[] = [], partial: string[] = [];
        for (let i = 0; i < event.results.length; i++) (event.results[i].isFinal ? final : partial).push(event.results[i][0].transcript);
        const finalText = final.join(" ");
        setText(finalText); setInterim(partial.join(" "));
        onPatchRef.current(parseVoiceProduct(finalText).patch);
      };
      r.onerror = (event) => {
        if (token !== session.current) return;
        setError(messages[event.error] ?? "Распознавание остановлено с ошибкой. Проверь заполненные поля или попробуй снова.");
        destroy(); setInterim(""); setPhase("stopped");
      };
      r.onend = () => {
        if (token !== session.current) return;
        destroy(); setInterim(""); setPhase("stopped");
      };
      r.start();
      if (token !== session.current) return;
      setPhase("listening");
      timeout.current = setTimeout(() => {
        if (token !== session.current) return;
        setError("Запись остановлена через 90 секунд. Проверь поля; при необходимости начни заново.");
        destroy(); setInterim(""); setPhase("stopped");
      }, 90000);
    } catch (cause) {
      if (token !== session.current) return;
      const name = cause instanceof Error ? cause.name : "";
      setError(name === "NotAllowedError" ? messages["not-allowed"] : name === "NotFoundError" || name === "NotReadableError" ? messages["audio-capture"] : "Не удалось запустить микрофон и распознавание. Можно заполнить поля вручную.");
      destroy(); setPhase("stopped");
    }
  }

  return <section className="voice-product space-y-4" aria-label="Голосовое заполнение продукта" data-no-swipe>
    <div><h3 className="text-base font-semibold">Заполнить голосом</h3><p className="mt-2 text-xs leading-relaxed text-mute">Назови поля и значения <b>на 100 г / 100 мл</b>. Например: «Название — йогурт клубничный. На сто граммов: калории 85, белки 6, жиры 2,5, углеводы 10».</p></div>
    <p className="voice-privacy">Распознавание выполняет сервис браузера: звук может отправляться его поставщику и может потребоваться интернет. Приложение не сохраняет аудио. Микрофон включится только после нажатия «Начать запись» и разрешения браузера.</p>
    {!supported && <p role="status" className="text-sm text-warn">Голосовой ввод недоступен в этом браузере или соединение не защищено. Попробуй обновлённый Chrome на Android по HTTPS либо заполни форму вручную.</p>}
    <div className="voice-meter" ref={meter} role="img" aria-label="Уровень звука микрофона">{Array.from({ length: 17 }, (_, i) => <span key={i} />)}</div>
    <p role="status" className="text-center text-xs text-mute">{phase === "starting" ? "Подключение микрофона…" : phase === "listening" ? "Слушаю · полоски показывают уровень звука" : phase === "stopping" ? "Завершаю распознавание…" : phase === "stopped" ? "Запись завершена. Проверь результат." : "Микрофон выключен"}</p>
    {error && <p role="alert" className="text-xs leading-relaxed text-warn">{error}</p>}
    <div className="rounded-xl border border-line p-3"><h4 className="text-xs font-semibold">Распознанная речь</h4><p className="mt-2 text-sm leading-relaxed" aria-live="polite">{text || "Пока нет распознанного текста."} {interim && <span className="text-mute">{interim}</span>}</p><p className="mt-2 text-[11px] text-mute">Предварительные слова показаны светлее. В поля попадают только завершённые фразы с подписями.</p></div>
    <dl className="voice-fields">{labels.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{result.patch[key] ?? initial[key] ?? "—"}{result.patch[key] !== undefined && <small> · из речи</small>}</dd></div>)}</dl>
    {result.warnings.map((warning) => <p key={warning} role="alert" className="text-xs leading-relaxed text-warn">{warning}</p>)}
    <p className="text-[11px] leading-relaxed text-mute">Проверь все значения. Неясные поля не угадываются и сохраняют исходное значение. Продукт не сохраняется автоматически. Повторная запись заменяет результат этой попытки, отмена возвращает исходные поля.</p>
    {!busy && <Btn className="w-full" disabled={!supported} onClick={() => void start()}>{phase === "idle" ? "Начать запись" : "Записать заново"}</Btn>}
    {phase === "listening" && <Btn className="w-full" onClick={stop}>Остановить запись</Btn>}
    <div className="flex gap-2"><Btn variant="soft" className="flex-1" onClick={() => { destroy(); onCancel(); }}>Отмена</Btn><Btn className="flex-1" disabled={busy || !Object.keys(result.patch).length} onClick={() => { destroy(); onDone(); }}>Проверить в форме</Btn></div>
  </section>;
}
