// The record → score → ticket flow, on this device.

import { factsFor, writeTicket } from '../core/agent';
import { spectrogramBytes } from '../core/dsp';
import { bandDeviation, explain, features, fit, score, seedOf, status } from '../core/model';
import { fanSound } from '../core/synth';
import type { Lang, Source } from '../core/types';
import type { Machine } from './repo';
import { ctx } from './state';
import { deviceLabel } from './sync';

export async function relearn(machine: Machine) {
  const clips = await ctx.repo.clips(machine.id);
  const t0 = performance.now();
  const model = fit(clips.map((c) => c.f), seedOf(machine.id));
  const ms = performance.now() - t0;
  const m = await ctx.repo.saveModel(machine, model);
  return { model, machine: m, ms, n: clips.length };
}

export async function runCheck(machine: Machine, y: Float32Array, source: Source, ts = Date.now()) {
  const model = await ctx.repo.model(machine.id);
  if (!model) throw new Error('Learn this machine\'s healthy sound first.');
  const f = features(y);
  const s = score(model, f);
  const st = status(s.ratio);
  const c = await ctx.repo.saveCheck({
    machineId: machine.id, ts, ratio: s.ratio, patternRatio: s.patternRatio, bandRatio: s.bandRatio, status: st,
    explanation: explain(model, f), source, f, spec: spectrogramBytes(y),
    bandZ: bandDeviation(model, f.profile).map((z) => Math.round(z * 10) / 10), device: deviceLabel(),
  });
  if (st !== 'healthy') await makeTicket(machine, c.id, await ctx.repo.lang());
  return c;
}

export async function makeTicket(machine: Machine, checkId: string, language: Lang) {
  const check = await ctx.repo.check(checkId);
  if (!check) return null;
  const history = await ctx.repo.checks(machine.id);
  const facts = factsFor(machine, check, history);
  const { ticket, source } = await writeTicket(facts, language, ctx.api);
  const existing = await ctx.repo.ticketFor(checkId, machine.id);
  return ctx.repo.saveTicket({
    id: existing?.id, machineId: machine.id, checkId, ts: existing?.ts || Date.now(), ticket, source, facts,
    done: existing?.done || false, ticked: existing?.ticked || [],
  });
}

/** A fan with a synthetic sound, five healthy clips, a week of checks and one alert: every screen in a minute. */
export async function addSample(): Promise<Machine | null> {
  if ((await ctx.repo.machines()).some((m) => m.sample)) return null;
  const m = await ctx.repo.saveMachine({ name: 'Sample fan', type: 'Fan', location: 'Bay 2', rpm: '1475', service: '', sample: true });
  for (let s = 1; s <= 5; s++) await ctx.repo.addClip(m.id, features(fanSound({ seed: s })), 'sample');
  const { machine } = await relearn(m);
  const plan: [number, boolean][] = [[6, false], [5, false], [4, false], [3, false], [2, false], [1, false], [0.02, true]];
  for (const [days, fault] of plan) await runCheck(machine, fanSound({ seed: 500 + Math.round(days * 10), fault }), 'sample', Date.now() - days * 864e5);
  return machine;
}
