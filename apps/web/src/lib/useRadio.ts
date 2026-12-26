import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveState } from "@krikbuzz/client-core";

const CAPTION_MS_PER_CHAR = 53;
const CAPTION_MIN_MS = 2800;

const quiet = () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); };

/**
 * Radio: the recorded clip for an over when there is one, otherwise the ball's commentary read by the phone.
 * "Captions only" keeps the words and drops the sound.
 */
export function useRadio(state: LiveState, silent: boolean) {
  const [on, setOn] = useState(false);
  const [caption, setCaption] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playing = useRef(false);
  const lastRecap = useRef<string>("");
  const lastSeq = useRef(0);
  const last = state.balls[state.balls.length - 1];
  const line = last ? state.commentary[last.seq] : undefined;
  const recap = state.recaps[state.recaps.length - 1];

  const speak = useCallback((text: string) => {
    setCaption(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCaption(""), Math.max(CAPTION_MIN_MS, text.length * CAPTION_MS_PER_CHAR));
    if (silent || !("speechSynthesis" in window)) return;
    quiet();
    const clip = new SpeechSynthesisUtterance(text);
    clip.lang = "en-IN";
    clip.rate = 1.1;
    window.speechSynthesis.speak(clip);
  }, [silent]);

  const stop = useCallback(() => {
    quiet();
    audio.current?.pause();
    playing.current = false;
    if (timer.current) clearTimeout(timer.current);
    setCaption("");
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (!on || !last || !line || playing.current || lastSeq.current === last.seq) return;
    lastSeq.current = last.seq;
    speak(line);
  }, [on, last, line, speak]);

  useEffect(() => {
    if (!recap || lastRecap.current === recap.audioUrl) return;
    lastRecap.current = recap.audioUrl;
    if (!on) return;
    quiet();
    if (timer.current) clearTimeout(timer.current);
    setCaption(recap.transcript);
    const done = () => { playing.current = false; setCaption(""); };
    if (silent) { timer.current = setTimeout(done, recap.durationMs); return; }
    audio.current ??= new Audio();
    audio.current.src = recap.audioUrl;
    audio.current.onended = done;
    playing.current = true;
    audio.current.play().catch(done);
  }, [on, recap, silent]);

  const toggle = useCallback(() => {
    if (on) stop();
    else {
      // A sound started by a tap unlocks later clips on phones.
      audio.current ??= new Audio();
      lastSeq.current = 0;
    }
    setOn(!on);
  }, [on, stop]);

  const read = useCallback((text: string) => { setOn(true); speak(text); }, [speak]);

  return { on, caption, toggle, read };
}
