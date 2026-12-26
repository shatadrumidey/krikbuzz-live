import type { ReactNode } from "react";
import type { Outcome } from "../lib/view.js";

export const tabs = ["Feed", "Score", "Chat", "Ask"] as const;
export type Tab = (typeof tabs)[number];
type Glyph = "mic" | Tab | "menu" | "radio" | "send" | "arrow" | "close" | "play" | "trophy" | "ball" | "bowled" | "duck";

export function Icon({ name, filled = false, size = 22 }: { name: Glyph; filled?: boolean; size?: number }) {
  const inner = filled ? "#455447" : "currentColor";
  const fill = filled ? "currentColor" : "none";
  const art: Record<Glyph, ReactNode> = {
    Feed: <><circle cx="12" cy="12" r="8.600" fill={fill} /><path d="M9.200 4.200c3.200 4.600 3.200 11 0 15.600m4.400-15.800c3.200 4.800 3.200 11.200 0 16" stroke={filled ? "var(--color-red)" : "currentColor"} strokeWidth="1.500" /></>,
    Score: <><path d="m13 7.800 3.200 3.200-7.700 8.200a2.200 2.200 0 0 1-3.200 0l-.5-.5a2.200 2.200 0 0 1 0-3.200Z" fill={fill} /><path d="m15.200 8.800 4.800-4.800" strokeWidth="2.300" /></>,
    Chat: <><path d="M19.8 17.3A9 9 0 1 0 5.2 18l-.6 2.4 3.1-.6a9 9 0 0 0 12.1-2.5Z" fill={fill} /><path d="M8 10.4h8m-8 3.2h5" stroke={inner} /></>,
    Ask: <><circle cx="12" cy="12" r="8.6" fill={fill} /><path d="M9.6 9a2.5 2.5 0 0 1 4.8 1c0 1.4-2.4 1.8-2.4 3.3m0 2.8h.01" stroke={inner} /></>,
    // The three lines of a menu, standing up as stumps with their bails
    menu: <g strokeWidth="2.200"><path d="M6 9v11.500M12 9v11.500M18 9v11.500" /><path className="k-bail k-bail-left" d="M6 4.800h4.300" /><path className="k-bail k-bail-right" d="M13.700 4.800H18" /></g>,
    radio: <><rect x="4" y="8" width="16" height="12" rx="3" /><path d="m7 8 10-4m-3 8h3m-3 4h3" /><circle cx="9" cy="14" r="2" /></>,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0m-7 7v3" /></>,
    send: <path d="m4 4 16 7.2a.9.9 0 0 1 0 1.6L4 20l2-6 8-2-8-2-2-6Z" fill="currentColor" strokeWidth=".8" />,
    arrow: <path d="M5 12h13m-5-5 5 5-5 5" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    play: <path d="m8 5 11 7-11 7Z" fill="currentColor" />,
    bowled: <><path d="M6.800 9.500 3 20M12 9v11.500M17.600 9l.8 11.500" strokeWidth="2.200" /><path d="m7.500 5.600 3-2.600m4 .4 3.600 2" strokeWidth="2.200" /></>,
    duck: <><path d="M9.300 10.500a3.900 3.900 0 1 1 6.600-2.900c0 1.700-.9 2.600-.9 3.900 0 1.100 1.400 1 3 .7 1-.2 2-.7 2.700-1.400.6 5-2.300 9-8 9-4.700 0-7.700-2-7.700-4.900 0-2 1.700-3.300 4.300-4.400Z" fill="currentColor" strokeWidth="1" /><path d="M8.300 7.300 4.500 8.200l4 1.300" fill="currentColor" strokeWidth="1.400" /></>,
    ball: <><circle cx="12" cy="12" r="8.600" /><path d="M10 3.800c3 4.800 3 11.600 0 16.400m3.800-16.200c3 4.800 3 11.200 0 16" strokeWidth="1.400" /></>,
    trophy: <path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 1v5m-4 2h8" />,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{art[name]}</svg>;
}

const ballColor = (result: Outcome, redBoundaries: boolean) =>
  result === "W" || (redBoundaries && result >= 4) ? "bg-red text-ivory" : result >= 4 ? "bg-moss text-ivory" : result > 0 ? "bg-[#939c78]/45 text-[#2c3a2e]" : "k-dot";

/* Each ball of the match is drawn as a ball: one stitched seam, turned to the side so the number stays clear */
export function BallMark({ result, label = String(result), className = "", redBoundaries = false }: { result: Outcome; label?: string; className?: string; redBoundaries?: boolean }) {
  const dot = label === "0";
  return <span className={`k-ball relative overflow-hidden rounded-full! font-bold ${ballColor(result, redBoundaries)} ${className}`}>
    {!dot && <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" className="absolute inset-0 size-full opacity-45"><path d="M37 5c6 12 6 26 0 38" strokeWidth="1.300" /><path d="M33.500 3c6.500 13 6.500 29 0 42M40.500 8c5 10 5 22 0 32" strokeWidth="1.300" strokeDasharray="2 2.400" /></svg>}
    <span className={`relative ${dot ? "" : "-translate-x-[.12em]"} ${label.length > 1 || result === "W" ? "text-[.82em]" : ""}`}>{label}</span>
  </span>;
}

/* The match ball, small and red */
export function RedBall({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className={className}><circle cx="8" cy="8" r="8" fill="#682331" /><path d="M6.500 1c2.600 4.500 2.600 9.500 0 14M9.800 1c2.600 4.500 2.600 9.500 0 14" stroke="#e4e1d7" strokeDasharray="1.400 1.200" fill="none" /></svg>;
}

export function BallLoader({ label }: { label: string }) {
  return <p role="status" className="flex h-14 items-end justify-center"><span className="sr-only">{label}</span>
    <span className="motion-safe:animate-[ball-bounce_.42s_cubic-bezier(.3,.6,.5,1)_infinite_alternate]"><RedBall className="size-5" /></span>
  </p>;
}
