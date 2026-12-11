"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { haptic } from "@/lib/haptics";

/*
 * Voice input for Yan (ADR-050): the browser's own speech recognition (Web
 * Speech API: Chrome and Android, Safari on iPhone and Mac). Nothing is sent
 * to us; the words land in the text field, the person can fix them and send.
 * Where the browser has no recognition (Firefox, some in-app browsers) the
 * mic is simply not shown. One shared button for the guest menu, crew, hq.
 */

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
};
type RecCtor = new () => Rec;

const ctor = (): RecCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const LOCALE: Record<string, string> = { en: "en-US", ru: "ru-RU", vi: "vi-VN", uz: "uz-UZ", tg: "tg-TJ" };

const noop = () => () => {};

/** True once on the client when this browser can listen. */
export function useCanListen() {
  return useSyncExternalStore(
    noop,
    () => !!ctor(),
    () => false,
  );
}

/**
 * A round mic button. While listening it turns blue and pulses; the words
 * arrive in onText as they are heard (partial ones too, marked final=false),
 * so the field fills while the person speaks.
 */
export function MicButton({
  lang,
  onText,
  label = "Speak",
  size = 40,
  className = "",
}: {
  lang: string;
  onText: (text: string, final: boolean) => void;
  label?: string;
  size?: number;
  className?: string;
}) {
  const can = useCanListen();
  const [on, setOn] = useState(false);
  const rec = useRef<Rec | null>(null);
  const cb = useRef(onText);
  useEffect(() => {
    cb.current = onText;
  }, [onText]);
  useEffect(() => () => rec.current?.stop(), []);
  if (!can) return null;
  const start = () => {
    const C = ctor();
    if (!C) return;
    const r = new C();
    r.lang = LOCALE[lang] ?? lang;
    r.interimResults = true;
    r.continuous = false;
    let said = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) said += res[0]!.transcript;
        else interim += res[0]!.transcript;
      }
      cb.current((said + interim).trim(), !interim);
    };
    r.onend = () => {
      setOn(false);
      rec.current = null;
    };
    r.onerror = () => setOn(false);
    rec.current = r;
    try {
      r.start();
      haptic("light");
      setOn(true);
    } catch {
      setOn(false);
    }
  };
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={() => (on ? rec.current?.stop() : start())}
      style={{ width: size, height: size }}
      className={`press relative grid shrink-0 place-items-center rounded-full transition-colors ${on ? "bg-g-blue text-white" : "bg-g-fill text-g-ink"} ${className}`}
    >
      {on && <span className="absolute inset-0 animate-ping rounded-full bg-g-blue/30" />}
      {on ? <Square size={size * 0.36} fill="currentColor" strokeWidth={0} /> : <Mic size={size * 0.45} strokeWidth={2.2} />}
    </button>
  );
}
