import { useEffect, useId, useRef } from 'react'
import type { Zone } from '@krikbuzz/shared'
import type { Outcome } from '../lib/view.js'

/* The ground is seen from behind the bowler, so a right-hander's off side is on the left.
   Every shot goes where the commentary says it went. */
type Point = { x: number; y: number }
type Shot = { to: Point; rise: number; bounces: number; time: number }
const release = { x: 175, y: 136 }
const pitchAt = { x: 172.5, y: 104 }
const bat = { x: 171, y: 88 }
const delivery = 420
/* How high, how many bounces and how long, by runs. Where it goes comes from the ball's zone. */
const flights: Record<number, Omit<Shot, 'to'> & { reach: number }> = {
  0: { rise: 4, bounces: 1, time: 300, reach: .2 },
  1: { rise: 5, bounces: 2, time: 700, reach: .55 },
  2: { rise: 5, bounces: 2, time: 850, reach: .75 },
  3: { rise: 5, bounces: 2, time: 950, reach: .85 },
  4: { rise: 8, bounces: 2, time: 800, reach: 1 },
  6: { rise: 118, bounces: 1, time: 1050, reach: 1.12 },
}
const edges: Record<Zone, Point> = {
  fine_leg: { x: 262, y: 44 }, square_leg: { x: 318, y: 86 }, midwicket: { x: 306, y: 142 }, long_on: { x: 236, y: 178 },
  straight: { x: 171, y: 182 }, long_off: { x: 106, y: 178 }, cover: { x: 36, y: 142 }, point: { x: 21, y: 92 },
  third_man: { x: 80, y: 46 }, behind_keeper: { x: 171, y: 40 }, bowler: { x: 172, y: 134 }, none: { x: 166, y: 62 },
}
const flightFor = (result: number) => flights[result] ?? flights[result > 4 ? 4 : 3]!
function shotFor(result: Outcome, zone: Zone): Shot | null {
  if (result === 'W') return null
  const { reach, ...flight } = flightFor(result)
  const edge = edges[zone]
  return { ...flight, to: { x: bat.x + (edge.x - bat.x) * reach, y: bat.y + (edge.y - bat.y) * reach } }
}
const bowled = 340

/* How long after the ball is bowled the result is known. The score waits for it. */
export const landing = (result: Outcome) => result === 'W' ? bowled : delivery + flightFor(result).time

const isImpact = (result: Outcome) => result === 'W' || result >= 4
const callOf = (result: Outcome) => result === 'W' ? 'WICKET' : result >= 6 ? 'SIX' : result >= 4 ? 'FOUR' : ''

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (t: number) => Math.min(1, Math.max(0, t))
const out = (t: number) => 1 - (1 - t) ** 1.9

function shotAt(shot: Shot, t: number) {
  const along = shot.rise > 50 ? t : out(t)
  const hop = shot.bounces === 1 ? 4 * t * (1 - t) : Math.abs(Math.sin(along * Math.PI * shot.bounces)) * (1 - along)
  return { x: mix(bat.x, shot.to.x, along), y: mix(bat.y, shot.to.y, along), h: shot.rise * hop + (1 - along) * 5 }
}
function trailTo(result: Outcome, zone: Zone, end: number) {
  const shot = shotFor(result, zone)
  if (!shot || result === 0) return ''
  return Array.from({ length: 41 }, (_, i) => shotAt(shot, end * i / 40)).map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${(p.y - (shot.rise > 50 ? p.h : 0)).toFixed(1)}`).join('')
}

export function MatchStage({ result, zone, cue, reduce, redBall = false, light = false }: { result: Outcome; zone: Zone; cue: number; reduce: boolean; redBall?: boolean; light?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const clip = useId()
  useEffect(() => {
    const el = root.current
    if (!el) return
    const part = (name: string) => el.querySelector<SVGElement & HTMLElement>(`[data-part="${name}"]`)!
    const field = part('field'), close = part('close'), ball = part('ball'), shade = part('shade'), trail = part('trail'), rope = part('rope')
    const ring = part('ring'), word = part('word'), near = part('near'), nearShade = part('near-shade'), umpire = part('umpire')
    const ready = part('ready')
    const stumps = [0, 1, 2].map(i => part(`stump-${i}`))
    const bails = [0, 1].map(i => part(`bail-${i}`))
    const arms = [part('arm-left'), part('arm-right')]
    const show = (node: SVGElement | HTMLElement, value: number) => { node.style.opacity = value.toFixed(3) }
    const place = (p: { x: number; y: number; h: number }, r: number) => {
      ball.setAttribute('transform', `translate(${p.x.toFixed(2)} ${(p.y - p.h).toFixed(2)}) scale(${r.toFixed(2)})`)
      shade.setAttribute('transform', `translate(${p.x.toFixed(2)} ${(p.y + 2).toFixed(2)}) scale(${(1 + p.h / 90).toFixed(2)})`)
    }
    const rest = () => {
      show(field, 1); show(close, 0); show(ball, 0); show(shade, 0); show(rope, 0); show(ring, 0); show(word, 0); show(umpire, 0); show(trail, 1)
      show(ready, 1)
      trail.setAttribute('d', trailTo(result, zone, 1))
    }
    /* The umpire's signals: arm waved for four, both arms up for six, finger up for out */
    const signal = (t: number) => {
      const up = out(clamp(t / 300))
      const left = result === 6 ? 166 * up : 6
      const right = result === 'W' ? -176 * up : result === 6 ? -166 * up : -88 * up + 20 * up * Math.sin(Math.max(0, t - 200) / 115)
      arms[0]!.setAttribute('transform', `translate(158 57) rotate(${left.toFixed(1)})`)
      arms[1]!.setAttribute('transform', `translate(184 57) rotate(${right.toFixed(1)})`)
    }
    rest()
    if (!cue) return
    const impact = isImpact(result)
    if (reduce || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (!impact) return
      show(word, 1); show(umpire, 1); signal(300); show(field, .3); word.style.transform = 'none'
      const timer = setTimeout(rest, 1600)
      return () => clearTimeout(timer)
    }

    const spoken = (t: number, from: number, hold: number) => {
      const enter = out(clamp((t - from) / 260)), leave = clamp((t - from - hold) / 180)
      show(word, enter * (1 - leave)); show(umpire, enter * (1 - leave)); signal(t - from)
      word.style.transform = `translateY(${((1 - enter) * 22 - leave * 10).toFixed(1)}px)`
      return enter * (1 - leave)
    }
    const wicket = (t: number) => {
      show(field, 1 - clamp(t / 90) + clamp((t - 2080) / 200))
      show(close, clamp((t - 60) / 90) * (1 - clamp((t - 1950) / 130)))
      const go = clamp(t / bowled), after = Math.max(0, t - bowled) / 1000
      // In to the off stump, then away past it
      const x = after ? 156 - after * 95 : mix(214, 156, go), y = after ? 118 - after * 60 : go < .6 ? mix(60, 168, (go / .6) ** 1.5) : mix(168, 118, out((go - .6) / .4))
      near.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(t * .9).toFixed(0)}) scale(${mix(1.5, 1, go).toFixed(2)})`)
      show(near, 1 - clamp((after - .45) / .2))
      nearShade.setAttribute('transform', `translate(${x.toFixed(1)} 172)`)
      show(nearShade, .35 * (1 - clamp(after / .3)))
      const fall = [{ turn: -58, dx: -26 }, { turn: -9, dx: -3 }, { turn: 5, dx: 2 }]
      stumps.forEach((stump, i) => {
        const k = out(clamp(after / (i ? .3 : .55)))
        stump.setAttribute('transform', `translate(${(fall[i]!.dx * k).toFixed(1)} ${(i ? 0 : -14 * Math.sin(k * Math.PI)).toFixed(1)}) rotate(${(fall[i]!.turn * k).toFixed(1)} ${151 + i * 20} 170)`)
      })
      bails.forEach((bail, i) => {
        const s = Math.min(after, .95)
        bail.setAttribute('transform', `translate(${((i ? 62 : -48) * s).toFixed(1)} ${(-165 * s + 230 * s * s).toFixed(1)}) rotate(${((i ? 420 : -330) * s).toFixed(0)} ${i ? 181 : 161} 72)`)
      })
      const said = spoken(t, bowled + 560, 960)
      show(close, Number(close.style.opacity) * (1 - said * .9))
      return t < 2300
    }
    const shot = shotFor(result, zone)
    const play = (t: number) => {
      if (t < delivery) {
        const k = t / delivery, down = clamp(k / .58), up = clamp((k - .58) / .42)
        place(k < .58 ? { x: mix(release.x, pitchAt.x, down), y: mix(release.y, pitchAt.y, down), h: 17 * (1 - down * down) } : { x: mix(pitchAt.x, bat.x, up), y: mix(pitchAt.y, bat.y, up), h: 7 * out(up) }, mix(1.15, .9, k))
        show(ball, 1); show(shade, .3); show(trail, 0)
        return true
      }
      if (!shot) return false
      const k = clamp((t - delivery) / shot.time), p = shotAt(shot, k), done = t - delivery - shot.time
      place(p, mix(.9, 1.15, clamp((p.y - 60) / 130)) + p.h / 110)
      trail.setAttribute('d', trailTo(result, zone, Math.max(.01, k)))
      show(trail, 1)
      show(ball, 1 - clamp((done - 120) / 200)); show(shade, .3 * (1 - clamp(done / 200)))
      if (result === 4 || result === 5) show(rope, clamp(done / 90) * (1 - clamp((done - 500) / 400)))
      if (result === 6) {
        const wave = clamp(done / 520)
        ring.setAttribute('transform', `translate(${shot.to.x} ${shot.to.y}) scale(${(1 + wave * 5).toFixed(2)})`)
        show(ring, done > 0 ? .5 * (1 - wave) : 0)
      }
      if (impact) show(field, 1 - .8 * spoken(t, delivery + shot.time + 30, 780))
      return done < (impact ? 1000 : 340)
    }
    let frame = 0, start = 0
    const loop = (now: number) => {
      start ||= now
      if (result === 'W' ? wicket(now - start) : play(now - start)) frame = requestAnimationFrame(loop)
      else rest()
    }
    show(trail, 0)
    show(ready, 0)
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [cue, result, zone, reduce])

  return <div ref={root} aria-hidden="true" className="pointer-events-none relative">
    <svg viewBox="0 0 342 200" fill="none" className="block h-auto w-full overflow-visible">
      <defs><clipPath id={clip}><ellipse cx="171" cy="108" rx="156" ry="75" /></clipPath></defs>
      <g data-part="field">
        <ellipse cx="171" cy="108" rx="163" ry="80" fill="#c3c7b1" />
        <g clipPath={`url(#${clip})`}>
          <path d="M0 0h342v200H0z" fill="#838d6a" />
          {[0, 1, 2, 3].map(i => <path key={i} d={`M${66 + i * 58} 20h29l${(i - 1.5) * 17 + 4} 176h-${37}z`} fill="#939c78" />)}
          <ellipse cx="171" cy="106" rx="88" ry="42" stroke="#e4e1d7" strokeOpacity=".7" strokeWidth="1.300" strokeDasharray="4 4" />
        </g>
        <ellipse data-part="rope" cx="171" cy="108" rx="159.500" ry="77.500" stroke="#fcfbf8" strokeWidth="5" style={{ opacity: 0 }} />
        <path d="M165 80h12l5 60h-22z" fill="#e4e1d7" /><path d="M163 91h16M160.500 131h21" stroke="#fcfbf8" strokeWidth="1.300" />
        <path d="M168 88v-11m3 11v-11m3 11v-11" stroke="#2c3a2e" strokeWidth="1.500" strokeLinecap="round" />
        <path d="M166.500 137v-14m4.500 14v-14m4.500 14v-14" stroke="#2c3a2e" strokeWidth="2" strokeLinecap="round" />
        <path data-part="trail" d={trailTo(result, zone, 1)} stroke="#fcfbf8" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" />
        <g data-part="ready" transform={`translate(${release.x} ${release.y + 7})`}>{redBall && <><circle r="5" className="fill-red stroke-ivory" strokeWidth=".7" /><path d="M-1.4-3.8q3 3.8 0 7.6" className="stroke-ivory" strokeWidth=".85" /></>}</g>
      </g>
      <ellipse data-part="ring" rx="6" ry="3" fill="#fcfbf8" style={{ opacity: 0 }} />
      <ellipse data-part="shade" rx="5" ry="2" fill="#2c3a2e" style={{ opacity: 0 }} />
      <g data-part="ball" style={{ opacity: 0 }}><circle r="5" className={redBall ? 'fill-red stroke-ivory' : 'fill-ivory'} strokeWidth=".7" />{redBall ? <path d="M-1.4-3.8q3 3.8 0 7.6" className="stroke-ivory" strokeWidth=".85" /> : <circle cx="1.400" cy="1.600" r="1.600" fill="#c3c7b1" />}</g>
      <g data-part="close" style={{ opacity: 0 }}>
        <ellipse cx="171" cy="173" rx="112" ry="15" fill="#c3c7b1" />
        <ellipse data-part="near-shade" rx="12" ry="3.500" fill="#2c3a2e" style={{ opacity: 0 }} />
        {[0, 1, 2].map(i => <path key={i} data-part={`stump-${i}`} d={`M${151 + i * 20} 170V78`} stroke={i === 1 ? '#e4e1d7' : '#c9ccba'} strokeWidth="8" strokeLinecap="round" />)}
        {[0, 1].map(i => <path key={i} data-part={`bail-${i}`} d={`M${153 + i * 20} 72h16`} stroke="#fcfbf8" strokeWidth="5" strokeLinecap="round" />)}
        <g data-part="near"><circle r="12" className={redBall ? 'fill-red stroke-ivory' : 'fill-ivory'} /><path d="M-9.500-7Q0-1 9.500-7M-9.500 7Q0 1 9.500 7" className={redBall ? 'stroke-ivory' : 'stroke-red'} strokeWidth="1.400" strokeDasharray="1.600 1.800" /></g>
      </g>
      <g data-part="umpire" style={{ opacity: 0 }} strokeLinecap="round" strokeLinejoin="round"><g transform="translate(0 -11)">
        <path d="M165 98v19m12-19v19" stroke="#c3c7b1" strokeWidth="7.500" />
        <path d="M160 53h22l3 45h-28z" fill="#fcfbf8" stroke="#fcfbf8" strokeWidth="6" />
        <path d="M171 57v38" stroke="#c3c7b1" strokeWidth="1.300" />
        <g data-part="arm-left"><path d="M0 0v27" stroke="#fcfbf8" strokeWidth="8.500" /><circle cy="32" r="4" fill="#c3c7b1" /></g>
        <g data-part="arm-right"><path d="M0 0v27" stroke="#fcfbf8" strokeWidth="8.500" /><circle cy="32" r="4" fill="#c3c7b1" />{result === 'W' && <path d="M0 34v7" stroke="#c3c7b1" strokeWidth="3" />}</g>
        <circle cx="171" cy="38" r="8.500" fill="#c3c7b1" />
        <path d="M158.500 34h25M164 32c0-8 14-8 14 0" fill="#fcfbf8" stroke="#fcfbf8" strokeWidth="3.500" />
      </g></g>
    </svg>
    <p data-part="word" style={{ opacity: 0 }} className={`k-num absolute inset-x-0 top-[60%] bottom-0 grid place-items-center text-[52px] leading-none lg:text-[72px] ${light ? 'text-red' : 'text-ivory'}`}>{callOf(result)}</p>
  </div>
}
