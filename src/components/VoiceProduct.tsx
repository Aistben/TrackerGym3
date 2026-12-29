import { useEffect, useRef, useState } from "react";
import { parseVoiceProduct, readVoiceResults, type VoiceSpeechResult, type VoiceProductPatch } from "../lib/voiceProduct";
import { Btn, Field } from "./ui";

type SpeechEvent = { results: { length: number; [index: number]: VoiceSpeechResult } };
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onstart: (() => void) | null; onaudiostart: (() => void) | null;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type VoiceWindow = Window & { AudioContext?: typeof AudioContext; SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition; webkitAudioContext?: typeof AudioContext };
const labels = [["name", "Название"], ["kcal", "Калории"], ["protein", "Белки, г"], ["fat", "Жиры, г"], ["carbs", "Углеводы, г"]] as const;
const messages: Record<string, string> = {
  "not-allowed": "Доступ к распознаванию запрещён. Разреши микрофон в настройках браузера либо заполни форму вручную.",
  "service-not-allowed": "Сервис распознавания недоступен в этом браузере. Можно заполнить продукт вручную.",
  "audio-capture": "Распознавание не получило микрофон. Попробуй повтор без индикатора или закрой другие приложения с микрофоном.",
  "network": "Ошибка соединения с сервисом распознавания. Полоски могут двигаться и без связи с этим сервисом. Проверь интернет или используй диктовку клавиатуры в поле текста ниже.",
  "no-speech": "Сервис не распознал речь. Попробуй ещё раз, произнося названия полей и числа.",
  "language-not-supported": "Браузер не поддерживает распознавание русской речи.",
};

export default function VoiceProduct({ initial, onPatch, onDone, onCancel }: {
  initial: VoiceProductPatch; onPatch: (patch: VoiceProductPatch) => void; onDone: () => void; onCancel: () => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "listening" | "stopping" | "stopped">("idle");
  const [text, setText] = useState("");
  const [hasInterim, setHasInterim] = useState(false);
  const [error, setError] = useState("");
  const [meterError, setMeterError] = useState("");
  const [useMeter, setUseMeter] = useState(() => typeof navigator === "undefined" || !/Android|iPhone|iPad/i.test(navigator.userAgent));
  const meter = useRef<HTMLDivElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const frame = useRef(0);
  const session = useRef(0);
  const stopping = useRef(false);
  const meterSession = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const transcript = useRef("");
  const onPatchRef = useRef(onPatch); onPatchRef.current = onPatch;
  const result = parseVoiceProduct(text);
  const w = (typeof window === "undefined" ? {} : window) as VoiceWindow;
  const supported = typeof window !== "undefined" && !!(w.SpeechRecognition ?? w.webkitSpeechRecognition) && window.isSecureContext;
  const meterSupported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!(w.AudioContext ?? w.webkitAudioContext);
  const busy = phase === "starting" || phase === "listening" || phase === "stopping";

  function releaseMeter() {
    meterSession.current++;
    cancelAnimationFrame(frame.current);
    stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
    if (audio.current) { void audio.current.close().catch(() => {}); audio.current = null; }
    meter.current?.querySelectorAll<HTMLElement>("span").forEach((bar) => { bar.style.height = "4px"; });
  }
  function destroy() {
    session.current++;
    timers.current.forEach(clearTimeout); timers.current = [];
    const r = recognition.current; recognition.current = null;
    if (r) { r.onstart = null; r.onaudiostart = null; r.onresult = null; r.onerror = null; r.onend = null; try { r.abort(); } catch { /* already ended */ } }
    releaseMeter();
  }
  function finish() {
    destroy(); setPhase("stopped");
    // Preserve interim-only results: user can inspect/edit and explicitly apply them.
    if (!transcript.current.trim()) setError((previous) => previous || "Сервис завершил попытку без текста. Работающий микрофон не гарантирует распознавание. Попробуй повтор без индикатора или микрофон клавиатуры в поле ниже.");
  }
  function stop() {
    if (phase !== "listening" && phase !== "starting") return;
    stopping.current = true;
    setPhase("stopping"); releaseMeter();
    try { recognition.current?.stop(); } catch { finish(); return; }
    if (recognition.current) timers.current.push(setTimeout(finish, 5000));
  }
  useEffect(() => {
    const leave = () => { destroy(); setPhase("stopped"); };
    const hidden = () => { if (document.hidden) leave(); };
    document.addEventListener("visibilitychange", hidden); window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", leave); destroy(); };
  }, []);

  async function startMeter(token: number) {
    const generation = meterSession.current;
    try {
      const Context = w.AudioContext ?? w.webkitAudioContext!;
      const context = new Context(); audio.current = context;
      await context.resume();
      if (token !== session.current || generation !== meterSession.current) return;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== session.current || generation !== meterSession.current) { mic.getTracks().forEach((track) => track.stop()); return; }
      stream.current = mic;
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(mic).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (token !== session.current || generation !== meterSession.current) return;
        analyser.getByteTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / data.length);
        meter.current?.querySelectorAll<HTMLElement>("span").forEach((bar, i) => { bar.style.height = `${4 + Math.min(1, rms * 7) * (20 + (1 - Math.abs(i - 8) / 9) * 36)}px`; });
        frame.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      if (token !== session.current || generation !== meterSession.current) return;
      releaseMeter();
      setMeterError("Индикатор уровня звука недоступен. Распознавание продолжает работать отдельно — следи за появлением текста.");
    }
  }

  /** Speech must start synchronously in the click gesture, never after getUserMedia. */
  function start(withMeter = useMeter) {
    if (busy || !supported) return;
    destroy(); const token = session.current;
    stopping.current = false;
    const prefix = transcript.current.trim();
    setError(""); setMeterError(""); setHasInterim(false); setPhase("starting");
    let receivedText = false, meterStarted = false;
    const live = () => {
      if (token !== session.current || stopping.current) return;
      setPhase("listening");
      if (withMeter && meterSupported && !meterStarted) { meterStarted = true; void startMeter(token); }
    };
    try {
      const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition!;
      const r = new Constructor(); recognition.current = r;
      // Mobile implementations often withhold finals in continuous mode.
      r.lang = "ru-RU"; r.continuous = false; r.interimResults = true;
      r.onstart = live; r.onaudiostart = live;
      r.onresult = (event) => {
        if (token !== session.current) return;
        receivedText = true; setError("");
        if (!stopping.current) setPhase("listening");
        const { finalText, visible, hasInterim: pending } = readVoiceResults(prefix, event.results);
        transcript.current = visible; setText(visible); setHasInterim(pending);
        onPatchRef.current(parseVoiceProduct(finalText).patch);
      };
      r.onerror = (event) => {
        if (token !== session.current) return;
        setError(messages[event.error] ?? "Сервис распознавания сообщил об ошибке. Услышанный текст сохранён ниже для проверки.");
        finish();
      };
      r.onend = () => { if (token === session.current) finish(); };
      r.start();
      if (token !== session.current) return;
      timers.current.push(setTimeout(() => {
        if (token === session.current && !receivedText) setError("Сервис пока не прислал слов. Полоски показывают только звук, не распознавание. Останови попытку и попробуй повтор без индикатора; также можно использовать микрофон клавиатуры ниже.");
      }, 12000));
      timers.current.push(setTimeout(() => {
        if (token !== session.current) return;
        setError("Попытка остановлена через 90 секунд. Проверь текст или попробуй ещё раз."); finish();
      }, 90000));
    } catch {
      if (token !== session.current) return;
      setError("Браузер не запустил распознавание. Попробуй другой браузер или микрофон клавиатуры в поле текста ниже."); finish();
    }
  }

  return <section className="voice-product space-y-4" aria-label="Голосовое заполнение продукта" data-no-swipe>
    <div><h3 className="text-base font-semibold">Заполнить голосом</h3><p className="mt-2 text-xs leading-relaxed text-mute">Назови поля и значения <b>на 100 г / 100 мл</b>: «Название — йогурт клубничный. Калории 85, белки 6, жиры 2,5, углеводы 10». После паузы браузер может завершить попытку — нажми «Продолжить диктовку» для следующих полей.</p></div>
    <p className="voice-privacy">Распознавание выполняет сервис браузера: звук может отправляться его поставщику и может потребоваться интернет. Приложение не сохраняет аудио. Микрофон включится только после нажатия «Начать запись» и разрешения браузера.</p>
    {!supported && <p role="status" className="text-sm text-warn">Голосовой ввод недоступен в этом браузере или соединение не защищено. Попробуй Chrome на Android по HTTPS либо микрофон клавиатуры в поле ниже.</p>}
    {useMeter && meterSupported && <div className="voice-meter" ref={meter} role="img" aria-label="Уровень звука микрофона">{Array.from({ length: 17 }, (_, i) => <span key={i} />)}</div>}
    {!useMeter && <p className="text-[11px] leading-relaxed text-mute">Индикатор выключен для совместимости: микрофон использует только сервис распознавания. При желании включи полоски перед записью.</p>}
    <p role="status" className="text-center text-xs text-mute">{phase === "starting" ? "Ожидаю запуска сервиса распознавания…" : phase === "listening" ? "Распознавание запущено · жду слова от браузера" : phase === "stopping" ? "Завершаю распознавание…" : phase === "stopped" ? "Попытка завершена. Проверь текст и поля." : "Микрофон выключен"}</p>
    {error && <p role="alert" className="text-xs leading-relaxed text-warn">{error}</p>}
    {meterError && <p role="status" className="text-xs leading-relaxed text-mute">{meterError}</p>}
    <Field label="Распознанная речь — можно исправить после остановки">
      <textarea className="field min-h-28" rows={4} maxLength={10000} readOnly={busy} value={text} placeholder="Можно вставить текст или нажать микрофон на клавиатуре телефона" onChange={(event) => { transcript.current = event.target.value; setText(event.target.value); setHasInterim(false); }} />
    </Field>
    <p className="text-[11px] leading-relaxed text-mute">{hasInterim ? "Браузер прислал предварительные слова: они уже видны в предпросмотре. Проверь их и нажми «Проверить в форме», чтобы принять." : "Завершённые фразы заполняют поля. Распознанный текст можно проверить и принять вручную, даже если браузер не прислал окончательный результат."}</p>
    <dl className="voice-fields">{labels.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{result.patch[key] ?? initial[key] ?? "—"}{result.patch[key] !== undefined && <small>{hasInterim ? " · предварительно" : " · из текста"}</small>}</dd></div>)}</dl>
    {result.warnings.map((warning) => <p key={warning} role="alert" className="text-xs leading-relaxed text-warn">{warning}</p>)}
    <p className="text-[11px] leading-relaxed text-mute">Проверь все значения. Неясные поля не угадываются и сохраняют исходное значение. Продукт не сохраняется автоматически. Отмена возвращает исходные поля.</p>
    {!busy && <>
      <label className="flex items-center gap-2 text-xs text-mute"><input type="checkbox" checked={useMeter} disabled={!meterSupported} onChange={(event) => setUseMeter(event.target.checked)} />Показывать уровень микрофона (на некоторых телефонах мешает распознаванию)</label>
      <Btn className="w-full" disabled={!supported} onClick={() => start()}>{text ? "Продолжить диктовку" : phase === "idle" ? "Начать запись" : "Повторить запись"}</Btn>
      <Btn variant="soft" className="w-full" disabled={!supported} onClick={() => { setUseMeter(false); start(false); }}>Повторить без индикатора микрофона</Btn>
      {text && <Btn variant="soft" className="w-full" onClick={() => { transcript.current = ""; setText(""); setHasInterim(false); setError(""); onPatchRef.current({}); }}>Очистить текст и начать заново</Btn>}
    </>}
    {(phase === "listening" || phase === "starting") && <Btn className="w-full" onClick={stop}>Остановить запись</Btn>}
    <div className="flex gap-2"><Btn variant="soft" className="flex-1" onClick={() => { destroy(); onCancel(); }}>Отмена</Btn><Btn className="flex-1" disabled={busy || !Object.keys(result.patch).length} onClick={() => { destroy(); onPatchRef.current(result.patch); onDone(); }}>Проверить в форме</Btn></div>
  </section>;
}
