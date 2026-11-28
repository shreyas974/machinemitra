// Inline SVG charts, drawn at the width they are shown so labels stay readable on a phone. Bars grow in and lines
// draw on with CSS (app.css: .grow, .draw); reduced motion shows them finished.

import { N_BANDS, bandLabel } from '../core/dsp';
import type { Explanation } from '../core/types';
import type { Check } from './repo';
import { when } from './ui';

const C = { bad: '#b42318', warn: '#b07a12', calm: '#c9cec9', ink: '#232323', muted: '#5d5d5d', ok: '#2fbf71' };

export function sparkline(checks: Check[]): string {
  const pts = checks.slice(-12);
  if (pts.length < 2) return '';
  const w = 300, h = 36, max = Math.max(1.6, ...pts.map((c) => c.ratio));
  const x = (i: number) => (i / (pts.length - 1)) * (w - 8) + 4, y = (r: number) => h - 4 - (r / max) * (h - 8);
  const d = pts.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(c.ratio).toFixed(1)}`).join(' ');
  const dots = pts.map((c, i) => (c.status === 'healthy' ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(c.ratio).toFixed(1)}" r="3" fill="${c.status === 'alert' ? C.bad : '#8a5d00'}"/>`)).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${w}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" stroke="${C.bad}" stroke-opacity=".35" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/><path class="draw" pathLength="1" d="${d}" fill="none" stroke="${C.ink}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>${dots}</svg>`;
}

export function trendChart(checks: Check[], width: number): string {
  const pts = checks.slice(-14);
  const w = Math.max(280, width), h = 190, left = 34, bottom = 24, topPad = 18;
  const cap = Math.max(2, Math.min(3, Math.max(...pts.map((c) => c.ratio)) * 1.05));
  const slot = (w - left) / Math.max(pts.length, 1), bw = Math.min(40, slot - 10);
  const y = (r: number) => h - bottom - (Math.min(r, cap) / cap) * (h - bottom - topPad);
  const bars = pts.map((c, i) => {
    const x = left + i * slot + (slot - bw) / 2;
    const col = c.status === 'alert' ? C.bad : c.status === 'watch' ? C.warn : C.calm;
    const over = c.ratio > cap ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y(c.ratio) - 5).toFixed(1)}" font-size="12" text-anchor="middle" fill="${C.ink}" font-family="JetBrains Mono Variable, monospace">${c.ratio.toFixed(1)}×</text>` : '';
    return `<a href="#/result/${c.id}" aria-label="${when(c.ts)}: ${c.ratio.toFixed(2)} times the alert line"><rect class="grow" style="--i:${i}" x="${x.toFixed(1)}" y="${y(c.ratio).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, h - bottom - y(c.ratio)).toFixed(1)}" rx="5" fill="${col}"></rect>${over}</a>`;
  }).join('');
  const mono = 'font-family="JetBrains Mono Variable, monospace"';
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Score of the last ${pts.length} checks against the alert line">
    <line x1="${left}" x2="${w}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" stroke="${C.bad}" stroke-dasharray="4 4" stroke-opacity=".65"/>
    <text x="0" y="${(y(1) + 4).toFixed(1)}" font-size="12" fill="${C.muted}" ${mono}>1.0</text>
    <text x="0" y="${(y(2) + 4).toFixed(1)}" font-size="12" fill="${C.muted}" ${mono}>2.0</text>
    <line x1="${left}" x2="${w}" y1="${h - bottom}" y2="${h - bottom}" stroke="rgba(35,35,35,.16)"/>
    ${bars}
    <text x="${left}" y="${h - 5}" font-size="12" fill="${C.muted}">older</text><text x="${w}" y="${h - 5}" font-size="12" fill="${C.muted}" text-anchor="end">latest</text>
  </svg>`;
}

export function bandChart(exp: Explanation, width: number): string {
  const w = Math.max(280, width), h = 200, left = 36, top = 10, bottom = 26, lo = -12, hi = 18;
  const y = (d: number) => top + ((hi - Math.max(lo, Math.min(hi, d))) / (hi - lo)) * (h - top - bottom);
  const slot = (w - left) / N_BANDS, bw = Math.max(4, slot - 5);
  const area = exp.spread.map((s, i) => `<rect x="${(left + i * slot).toFixed(1)}" y="${y(2 * s).toFixed(1)}" width="${slot.toFixed(1)}" height="${(y(-2 * s) - y(2 * s)).toFixed(1)}" fill="${C.ok}" fill-opacity=".14"/>`).join('');
  const bars = exp.delta.map((d, i) => {
    const out = Math.abs(d) > 2 * exp.spread[i];
    const y0 = Math.min(y(d), y(0)), hh = Math.max(1.5, Math.abs(y(d) - y(0)));
    return `<rect class="grow ${d < 0 ? 'grow--down' : ''}" style="--i:${i}" x="${(left + i * slot + 2.5).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="2.5" fill="${out ? C.bad : '#7d827d'}"><title>${bandLabel(i)}: ${d > 0 ? '+' : ''}${d.toFixed(1)} dB</title></rect>`;
  }).join('');
  const mono = 'font-family="JetBrains Mono Variable, monospace"';
  const ticks = [-10, 0, 10].map((v) => `<text x="0" y="${(y(v) + 4).toFixed(1)}" font-size="12" fill="${C.muted}" ${mono}>${v > 0 ? '+' : ''}${v}</text>`).join('');
  const labels = [0, 8, 15].map((i, k) => `<text x="${(left + i * slot + (k === 2 ? slot : 0)).toFixed(1)}" y="${h - 6}" font-size="12" fill="${C.muted}" text-anchor="${k === 2 ? 'end' : 'start'}">${k === 2 ? '8 kHz' : bandLabel(i).split('–')[0]}</text>`).join('');
  return `<svg class="bands" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Change in each of 16 frequency bands, in dB, against the healthy baseline; the green band is the normal range">
    ${area}<line x1="${left}" x2="${w}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="rgba(35,35,35,.35)"/>${bars}${ticks}${labels}
  </svg><p class="note" style="margin-top:6px">dB change per frequency band. Green: its normal range. Red: outside it.</p>`;
}

/** A row of bars that moves like a live recording, for empty states and onboarding. */
export function waveArt(n = 60, alertFrom = 39, alertTo = 44): string {
  return `<svg class="wave-art" viewBox="0 0 ${n * 6} 64" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
    const h = 8 + Math.abs(Math.sin(i * 0.55) * 26 + Math.sin(i * 1.7) * 12);
    const bad = i > alertFrom && i < alertTo;
    return `<rect style="--i:${i}" x="${i * 6}" y="${32 - h / 2}" width="3" height="${h}" rx="1.5" fill="${bad ? C.bad : C.ink}" opacity="${bad ? 1 : 0.8}"/>`;
  }).join('')}</svg>`;
}
