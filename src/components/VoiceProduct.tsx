import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { parseVoiceProduct, readVoiceResults, type VoiceSpeechResult, type VoiceProductPatch } from "../lib/voiceProduct";
import { Btn } from "./ui";

type SpeechEvent = { results: { length: number; [index: number]: VoiceSpeechResult } };
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onstart: (() => void) | null; onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; abort(): void;
}
type VoiceWindow = Window & { AudioContext?: typeof AudioContext; SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition; webkitAudioContext?: typeof AudioContext };
export interface VoiceProductHandle { stop(): void }
const messages: Record<string, string> = {
  "not-allowed": "Разреши микрофон в настройках браузера. Поля можно заполнить вручную.",
  "service-not-allowed": "Сервис речи недоступен в этом браузере.",
  "audio-capture": "Не удалось получить звук микрофона.",
  "network": "Нет связи с сервисом распознавания. Проверь интернет или заполни поля вручную.",
  "language-not-supported": "Браузер не поддерживает распознавание русской речи.",
};

/** Inline recorder: the real product fields stay on screen throughout dictation. */
const VoiceProduct = forwardRef<VoiceProductHandle, {
  onStart: () => void; onPatch: (patch: VoiceProductPatch) => void;
}>(function VoiceProduct({ onStart, onPatch }, ref) {
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<"starting" | "listening">("starting");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [meterKind, setMeterKind] = useState<"level" | "events">("events");
  const [consented, setConsented] = useState(false);
  const level = useRef<HTMLDivElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const frame = useRef(0);
  const session = useRef(0);
  const meterGeneration = useRef(0);
  const running = useRef(false);
  const transcript = useRef("");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const callbacks = useRef({ onStart, onPatch }); callbacks.current = { onStart, onPatch };
  const w = (typeof window === "undefined" ? {} : window) as VoiceWindow;
  const supported = typeof window !== "undefined" && window.isSecureContext && !!(w.SpeechRecognition ?? w.webkitSpeechRecognition);

  function paint(height: number) {
    level.current?.querySelectorAll<HTMLElement>("span").forEach((bar, i) => { bar.style.height = `${4 + height * (1 - Math.abs(i - 6) / 8)}px`; });
  }
  function releaseMeter() {
    meterGeneration.current++;
    cancelAnimationFrame(frame.current);
    stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
    if (audio.current) { void audio.current.close().catch(() => {}); audio.current = null; }
    paint(0);
  }
  function detach() {
    const r = recognition.current; recognition.current = null;
    if (r) {
      r.onstart = null; r.onaudiostart = null; r.onspeechstart = null; r.onspeechend = null;
      r.onresult = null; r.onerror = null; r.onend = null;
      try { r.abort(); } catch { /* already ended */ }
    }
  }
  function stop() {
    running.current = false; session.current++;
    timers.current.forEach(clearTimeout); timers.current = [];
    detach(); releaseMeter(); setActive(false);
  }
  useImperativeHandle(ref, () => ({ stop }));
  useEffect(() => {
    const leave = () => stop();
    const hidden = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", hidden); window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", leave); stop(); };
  }, []);

  async function startMeter(token: number) {
    if (!navigator.mediaDevices?.getUserMedia || !(w.AudioContext ?? w.webkitAudioContext)) return;
    const generation = meterGeneration.current;
    try {
      const Context = w.AudioContext ?? w.webkitAudioContext!;
      const context = new Context(); audio.current = context;
      await context.resume();
      if (token !== session.current || generation !== meterGeneration.current) return;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== session.current || generation !== meterGeneration.current) { mic.getTracks().forEach((track) => track.stop()); return; }
      stream.current = mic;
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(mic).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      setMeterKind("level");
      const tick = () => {
        if (token !== session.current || generation !== meterGeneration.current) return;
        analyser.getByteTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / data.length);
        paint(Math.min(1, rms * 7) * 30);
        frame.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      if (token !== session.current || generation !== meterGeneration.current) return;
      releaseMeter(); setMeterKind("events");
    }
  }

  function start() {
    if (running.current || !supported) return;
    stop(); const token = session.current;
    running.current = true; setActive(true); setPhase("starting");
    setText(""); transcript.current = ""; setError(""); setWarnings([]); setConsented(true); setMeterKind("events");
    callbacks.current.onStart();
    let attempts = 0, emptyEnds = 0, meterStarted = false, eventOnly = false;
    let lastResultAt = Date.now();
    const fail = (message: string) => { if (token === session.current) { setError(message); stop(); } };
    const openAttempt = () => {
      if (!running.current || token !== session.current) return;
      if (++attempts > 30) { fail("Браузер слишком часто прерывает запись. Проверь поля и при необходимости запиши ещё раз."); return; }
      const prefix = transcript.current.trim();
      let received = false, retryWithoutMeter = false;
      try {
        const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition!;
        const r = new Constructor(); recognition.current = r;
        const valid = () => running.current && token === session.current && recognition.current === r;
        r.lang = "ru-RU"; r.continuous = false; r.interimResults = true;
        const live = () => {
          if (!valid()) return;
          setPhase("listening");
          if (!meterStarted && !eventOnly) { meterStarted = true; void startMeter(token); }
        };
        r.onstart = live; r.onaudiostart = live;
        // If a second microphone stream conflicts with mobile speech, keep a
        // truthful activity indicator driven by the recognizer's speech events.
        r.onspeechstart = () => { if (valid() && !stream.current) paint(24); };
        r.onspeechend = () => { if (valid() && !stream.current) paint(0); };
        r.onresult = (event) => {
          if (!valid()) return;
          received = true; emptyEnds = 0; lastResultAt = Date.now(); setPhase("listening");
          const { visible } = readVoiceResults(prefix, event.results);
          transcript.current = visible; setText(visible);
          const result = parseVoiceProduct(visible);
          callbacks.current.onPatch(result.patch);
          // Incomplete words during dictation are normal. Show parse issues only
          // when recording ends; the user sees/edit the same real form fields.
          setWarnings(result.warnings);
        };
        r.onerror = (event) => {
          if (!valid()) return;
          if (event.error === "no-speech") return;
          if (event.error === "audio-capture" && meterStarted && !eventOnly) {
            releaseMeter(); eventOnly = true; setMeterKind("events"); retryWithoutMeter = true; return;
          }
          fail(messages[event.error] ?? "Распознавание остановлено браузером. Заполненные поля сохранены.");
        };
        r.onend = () => {
          if (!valid()) return;
          r.onstart = null; r.onaudiostart = null; r.onresult = null; r.onerror = null; r.onend = null; r.onspeechstart = null; r.onspeechend = null;
          recognition.current = null;
          if (!received && !retryWithoutMeter && ++emptyEnds >= 3) { fail("Сервис не присылает текст. Проверь доступ к микрофону и интернет; можно заполнить поля вручную."); return; }
          setPhase("starting");
          timers.current.push(setTimeout(openAttempt, retryWithoutMeter ? 150 : 300));
        };
        r.start(); // Synchronous in the first user click; later attempts reuse consent.
      } catch { fail("Браузер не разрешил продолжить запись. Поля сохранены — нажми «Записать голосом» ещё раз."); }
    };
    openAttempt();
    if (token !== session.current) return;
    timers.current.push(setTimeout(() => fail("Запись завершена через 90 секунд. Проверь поля перед сохранением."), 90000));
    const checkResults = () => {
      if (!running.current || token !== session.current) return;
      if (Date.now() - lastResultAt >= 15000) { fail("Микрофон включался, но сервис не присылает текст. Проверь интернет или заполни поля вручную."); return; }
      timers.current.push(setTimeout(checkResults, 5000));
    };
    timers.current.push(setTimeout(checkResults, 15000));
  }

  return <div className="voice-inline space-y-2" data-no-swipe>
    {active ? <div className="voice-recording">
      <div className="min-w-0 flex-1">
        <div className="voice-meter" ref={level} role="img" aria-label={meterKind === "level" ? "Уровень звука микрофона" : "Активность речи по событиям распознавания"}>{Array.from({ length: 13 }, (_, i) => <span key={i} />)}</div>
        <p role="status" className="mt-1 text-center text-[11px] text-mute">{phase === "starting" ? "Подключение…" : meterKind === "level" ? "Идёт запись" : "Запись · индикатор активности речи"}</p>
      </div>
      <Btn variant="soft" size="sm" onClick={stop}>Остановить</Btn>
    </div> : <Btn variant="soft" size="sm" className="w-full" disabled={!supported} onClick={start}>Записать голосом</Btn>}
    {!consented && supported && <p className="text-[11px] leading-relaxed text-mute">Звук может отправляться сервису браузера. Аудио не сохраняем.</p>}
    {!supported && <p role="status" className="text-xs text-mute">Голосовой ввод недоступен. Поля можно заполнить вручную.</p>}
    {text && <p className="voice-heard" aria-label="Услышанный текст">{text}</p>}
    {error && <p role="alert" className="text-xs leading-relaxed text-warn">{error}</p>}
    {!active && warnings.map((warning) => <p key={warning} role="alert" className="text-xs leading-relaxed text-warn">{warning}</p>)}
  </div>;
});
export default VoiceProduct;
