import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveState } from "@krikbuzz/client-core";
import { enqueue } from "./radio.js";

type Recap = LiveState["recaps"][number];

/** A clip older than this is not started when the radio is switched on: the match has moved past it. */
const FRESH_MS = 30_000;
/** A few samples of silence. Playing it inside the tap lets a phone play the real clips later. */
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

/**
 * Radio is the recorded two-voice commentary: a clip after each over and a show when an innings ends.
 * A clip is never cut off by the next one. Between clips the ball's line is shown, not spoken.
 * "Captions only" keeps the words and drops the sound.
 */
export function useRadio(state: LiveState, silent: boolean) {
  const [on, setOn] = useState(false);
  const [transcript, setTranscript] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<Recap[]>([]);
  const busy = useRef(false);
  const heard = useRef(new Set<string>());
  const mute = useRef(silent);
  mute.current = silent;
  const last = state.balls[state.balls.length - 1];
  const line = (last && state.commentary[last.seq]) ?? "";

  const playNext = useCallback(function next() {
    if (timer.current) clearTimeout(timer.current);
    const clip = waiting.current.shift();
    busy.current = !!clip;
    setTranscript(clip?.transcript ?? "");
    if (!clip) return;
    if (mute.current) { timer.current = setTimeout(next, clip.durationMs); return; }
    const player = (audio.current ??= new Audio());
    player.onended = next;
    player.onerror = next;
    player.src = clip.audioUrl;
    // The browser refused to make sound: the words stay up for as long as the clip would have run.
    player.play().catch(() => { timer.current = setTimeout(next, clip.durationMs); });
  }, []);

  const stop = useCallback(() => {
    if (audio.current) { audio.current.onended = audio.current.onerror = null; audio.current.pause(); }
    if (timer.current) clearTimeout(timer.current);
    waiting.current = [];
    busy.current = false;
    setTranscript("");
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    for (const clip of state.recaps) {
      if (heard.current.has(clip.audioUrl)) continue;
      heard.current.add(clip.audioUrl);
      if (on) waiting.current = enqueue(waiting.current, clip);
    }
    if (on && !busy.current) playNext();
  }, [on, state.recaps, playNext]);

  const play = useCallback((clip: Recap) => {
    stop();
    waiting.current = [clip];
    setOn(true);
    playNext();
  }, [stop, playNext]);

  const toggle = useCallback(() => {
    if (on) { stop(); setOn(false); return; }
    const recent = state.recaps.filter((c) => c.over > 0).pop();
    if (recent && Date.now() - state.delayMs - recent.at < FRESH_MS) { play(recent); return; }
    const player = (audio.current ??= new Audio());
    player.src = SILENCE;
    player.play().catch(() => {});
    setOn(true);
  }, [on, stop, play, state.recaps, state.delayMs]);

  return { on, caption: transcript || line, toggle, play, latest: state.recaps[state.recaps.length - 1] ?? null };
}
