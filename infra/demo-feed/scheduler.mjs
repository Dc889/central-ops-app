import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export function idempotencyKey(cycleId, eventId) {
  return createHash('sha256').update(JSON.stringify([cycleId, eventId])).digest('hex');
}

export function parseTimeline(raw) {
  if (!Number.isInteger(raw?.duration_sec) || raw.duration_sec <= 0 ||
      !Number.isInteger(raw.tick_sec) || raw.tick_sec <= 0 || !Array.isArray(raw.events)) {
    throw new Error('剧本格式无效');
  }
  const ids = new Set();
  for (const e of raw.events) {
    if (!e.id || ids.has(e.id) || typeof e.kind !== 'string' ||
        !Number.isFinite(e.at_sec) || e.at_sec < 0 || e.at_sec >= raw.duration_sec ||
        e.minute !== e.at_sec / 60 || !Number.isFinite(e.duration_sec) ||
        e.duration_sec < 0 || e.at_sec + e.duration_sec > raw.duration_sec ||
        !e.params || typeof e.params !== 'object' || Array.isArray(e.params)) {
      throw new Error('剧本事件格式无效或标识重复');
    }
    ids.add(e.id);
  }
  return { ...raw, events: [...raw.events].sort((a, b) => a.at_sec - b.at_sec) };
}

export async function loadTimeline(path = new URL('./timeline.json', import.meta.url)) {
  return parseTimeline(JSON.parse(await readFile(path, 'utf8')));
}

export class Scheduler {
  constructor({ timeline, feeds = {}, ctx = {}, startAt = Date.now(), statePath, once = false }) {
    this.timeline = parseTimeline(timeline);
    this.feeds = feeds;
    this.ctx = ctx;
    this.startAt = startAt;
    this.statePath = statePath;
    this.once = once;
    this.cursor = 0;
    this.completed = new Set();
    this.recent = [];
    this.counts = Object.fromEntries(Object.keys(feeds).map(n => [n, { events: 0, ticks: 0, errors: 0 }]));
    this.running = false;
    this.busy = false;
    this.actions = this.timeline.events.map(e => ({ sec: e.at_sec, event: e }));
    for (let sec = 30; sec < timeline.duration_sec; sec += timeline.tick_sec) {
      this.actions.push({ sec, tick: true });
    }
    this.actions.sort((a, b) => a.sec - b.sec || Number(Boolean(a.tick)) - Number(Boolean(b.tick)));
    this.signature = createHash('sha256').update(JSON.stringify(this.timeline)).update(JSON.stringify(Object.keys(feeds))).digest('hex');
  }

  async restore() {
    if (!this.statePath) return;
    try {
      const s = JSON.parse(await readFile(this.statePath, 'utf8'));
      if (s.signature !== this.signature || s.startAt !== this.startAt || s.once !== this.once ||
          !Number.isSafeInteger(s.cursor) || s.cursor < 0 || !Array.isArray(s.completed)) {
        throw new Error('状态与剧本或启动时间不一致，请使用新的状态文件');
      }
      this.cursor = s.cursor;
      this.completed = new Set(s.completed);
      this.counts = s.counts;
      this.recent = s.recent;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  async save() {
    if (!this.statePath) return;
    await mkdir(dirname(this.statePath), { recursive: true });
    const tmp = `${this.statePath}.tmp`;
    await writeFile(tmp, JSON.stringify({ signature: this.signature, startAt: this.startAt, once: this.once,
      cursor: this.cursor, completed: [...this.completed], counts: this.counts, recent: this.recent }), 'utf8');
    await rename(tmp, this.statePath);
  }

  status(now = Date.now()) {
    const elapsed = Math.max(0, (now - this.startAt) / 1000);
    const cycle = this.once ? 0 : Math.floor(elapsed / this.timeline.duration_sec);
    return { running: this.running, start_at: new Date(this.startAt).toISOString(),
      cycle_id: `${this.startAt}:${cycle}`, cycle_number: cycle + 1,
      cycle_second: this.once ? Math.min(elapsed, this.timeline.duration_sec) : elapsed % this.timeline.duration_sec,
      recent_events: structuredClone(this.recent), feeds: structuredClone(this.counts) };
  }

  async advance(now = Date.now()) {
    if (this.busy) throw new Error('调度器正在执行');
    this.busy = true;
    try {
      const elapsed = (now - this.startAt) / 1000;
      while (true) {
        const cycle = Math.floor(this.cursor / this.actions.length);
        const action = this.actions[this.cursor % this.actions.length];
        if ((this.once && cycle > 0) || cycle * this.timeline.duration_sec + action.sec > elapsed) break;
        const cycleId = `${this.startAt}:${cycle}`;
        const event = action.event;
        const names = action.tick || event.kind === 'background' ? Object.keys(this.feeds)
          : Object.keys(this.feeds).filter(n => event.kind.startsWith(`${n}.`));
        for (const name of names) {
          const eventId = action.tick ? `tick:${action.sec}` : event.id;
          const key = idempotencyKey(cycleId, `${name}:${eventId}`);
          if (this.completed.has(key)) continue;
          const activeEvents = this.timeline.events.filter(e => e.at_sec <= action.sec && action.sec < e.at_sec + e.duration_sec);
          const context = { ...this.ctx, demo_feed: true, cycleId, eventId, idempotencyKey: key,
            t: action.sec, activeEvents, counts: this.counts };
          try {
            if (action.tick) await this.feeds[name].tick(context, action.sec);
            else await this.feeds[name].runEvent(context, { ...event, cycleId, eventId, idempotencyKey: key });
            this.counts[name][action.tick ? 'ticks' : 'events']++;
            this.completed.add(key);
            await this.save();
          } catch {
            this.counts[name].errors++;
            this.recent.push({ cycleId, at_sec: action.sec, kind: event?.kind ?? 'tick', feed: name, status: '执行失败' });
            this.recent = this.recent.slice(-50);
            await this.save();
            throw new Error(`馈送模块 ${name} 执行失败，事件 ${eventId}`);
          }
        }
        this.recent.push({ cycleId, at_sec: action.sec, kind: event?.kind ?? 'tick', status: '完成' });
        this.recent = this.recent.slice(-50);
        this.cursor++;
        if (this.cursor % this.actions.length === 0) this.completed.clear();
        await this.save();
      }
    } finally { this.busy = false; }
  }

  async run({ signal } = {}) {
    this.running = true;
    try {
      while (!signal?.aborted) {
        await this.advance();
        if (this.once && Date.now() >= this.startAt + this.timeline.duration_sec * 1000) break;
        await sleep(200, undefined, { signal });
      }
    } catch (error) { if (error.name !== 'AbortError') throw error; }
    finally { this.running = false; }
  }
}
