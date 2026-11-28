// 15 scripted alert scenarios for the ticket agent: machine, score, earlier alerts, changed bands (Hz, dB, z), level.
import { EDGES, bandLabel } from '../web/src/core/dsp';
import type { Facts } from '../web/src/core/types';

const band = (hz: number) => EDGES.findIndex((e, i) => hz >= e && hz < EDGES[i + 1]);
type Row = [name: string, ratio: number, nHist: number, changes: [hz: number, db: number, z: number][], overall: number];
const S: Row[] = [
  ['Fan 1', 1.15, 0, [[3000, 3.1, 2.2]], 0.8], ['Fan 1', 1.8, 1, [[150, 6.4, 4.1], [200, 4.2, 3.0]], 2.1], ['Fan 1', 2.6, 4, [[150, 9.8, 6.5]], 4.0],
  ['Compressor A', 1.2, 0, [[6000, 2.8, 2.1]], 0.5], ['Compressor A', 2.3, 3, [[6000, 8.1, 5.6], [7500, 6.0, 4.4]], 3.2],
  ['Lathe 2', 1.5, 0, [[800, 5.0, 3.3]], 1.0], ['Lathe 2', 1.9, 2, [[1200, -4.5, -3.1]], -1.5],
  ['Pump 3', 1.4, 1, [[4000, 4.4, 2.9]], 1.2], ['Pump 3', 3.1, 5, [[4000, 11.2, 7.0], [6000, 7.5, 5.1]], 5.5],
  ['Grinder', 1.1, 0, [[300, 2.2, 2.0]], 0.3], ['Grinder', 2.0, 2, [[400, 6.9, 4.8]], 2.6],
  ['CNC 1', 1.3, 0, [[1600, 3.6, 2.4]], 0.9], ['CNC 1', 2.8, 3, [[7500, 9.0, 6.2]], 3.3],
  ['Motor B', 1.6, 1, [[60, -5.2, -3.4]], -4.0], ['Motor B', 2.2, 3, [[100, 7.7, 5.0]], 3.8],
];

export const SCENARIOS: Facts[] = S.map(([name, ratio, nHist, changes, overall]) => ({
  machine: { name }, ratio, patternRatio: +(ratio * 0.7).toFixed(2), bandRatio: ratio, overallDb: overall,
  history: [...Array(nHist).fill({ ratio: 1.5, status: 'alert' as const }), { ratio, status: ratio <= 1.25 ? 'watch' as const : 'alert' as const }],
  changes: changes.map(([hz, db, z]) => ({ band: band(hz), label: bandLabel(band(hz)), changeDb: db, z, direction: db > 0 ? 'louder' as const : 'quieter' as const })),
}));
