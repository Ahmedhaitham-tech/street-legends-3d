import { CARS, PAINTS } from './cars';
import { MISSIONS } from './missions';
import { clamp } from '../engine/math';
import type { Work } from './jobs';

export interface GarageConfig { car: string; color: string }
export interface Settings {
  volume: number;
  engine: number;
  muted: boolean;
  transmission: 'auto' | 'manual';
  quality: 'low' | 'medium' | 'high';
  camDistance: number;
  traffic: 'off' | 'light' | 'normal';
  people: 'off' | 'few' | 'many';
  /** Police chase you after crashes in Free Drive (always on in Getaway). */
  police: boolean;
  /** Rear-view and side mirrors: off, in the cockpit and hood views only, or in every view. */
  mirrors: 'off' | 'cockpit' | 'all';
  /** Phone and tablet */
  steering: 'buttons' | 'wheel' | 'tilt';
  tiltSens: number;
  haptics: boolean;
  controlSize: 'small' | 'medium' | 'large';
  leftHand: boolean;
  fullscreen: boolean;
}
export interface Record_ { stars: number; best: number }
export interface Save {
  garage: GarageConfig;
  settings: Settings;
  records: { [id: string]: Record_ };
  lastMission: string;
  /** Money earned from phone jobs. */
  work: Work;
}

const KEY = 'street-legends-3d.v1';

export function defaultSave(mobile = false): Save {
  return {
    garage: { car: CARS[0].id, color: PAINTS[0] },
    settings: { volume: 0.7, engine: 0.7, muted: false, transmission: 'auto', quality: mobile ? 'low' : 'medium', camDistance: 8, traffic: 'normal', people: mobile ? 'few' : 'many', police: true,
      steering: mobile ? 'wheel' : 'buttons', tiltSens: 1, haptics: true, controlSize: 'medium', leftHand: false, fullscreen: true, mirrors: 'cockpit' },
    records: {},
    lastMission: 'free',
    work: { cash: 0, rides: 0, deliveries: 0, stars: 0, rated: 0 },
  };
}

/** Merge stored data over defaults, discarding anything invalid. */
export function parseSave(text: string | null, mobile = false): Save {
  const d = defaultSave(mobile);
  if (!text) return d;
  try {
    const s = JSON.parse(text);
    if (CARS.some((c) => c.id === s.garage?.car)) d.garage.car = s.garage.car;
    if (/^#[0-9a-f]{6}$/i.test(s.garage?.color)) d.garage.color = s.garage.color;
    const wk = s.work ?? {}, num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
    d.work = { cash: num(wk.cash), rides: num(wk.rides), deliveries: num(wk.deliveries), stars: num(wk.stars), rated: num(wk.rated) };
    const t = s.settings ?? {};
    if (Number.isFinite(t.volume)) d.settings.volume = clamp(t.volume, 0, 1);
    if (Number.isFinite(t.engine)) d.settings.engine = clamp(t.engine, 0, 1);
    if (typeof t.muted === 'boolean') d.settings.muted = t.muted;
    if (['auto', 'manual'].includes(t.transmission)) d.settings.transmission = t.transmission;
    if (['low', 'medium', 'high'].includes(t.quality)) d.settings.quality = t.quality;
    if (['off', 'light', 'normal'].includes(t.traffic)) d.settings.traffic = t.traffic;
    if (['off', 'few', 'many'].includes(t.people)) d.settings.people = t.people;
    if (typeof t.police === 'boolean') d.settings.police = t.police;
    if (['off', 'cockpit', 'all'].includes(t.mirrors)) d.settings.mirrors = t.mirrors;
    if (['buttons', 'wheel', 'tilt'].includes(t.steering)) d.settings.steering = t.steering;
    if (Number.isFinite(t.tiltSens)) d.settings.tiltSens = clamp(t.tiltSens, 0.5, 1.8);
    if (typeof t.haptics === 'boolean') d.settings.haptics = t.haptics;
    if (['small', 'medium', 'large'].includes(t.controlSize)) d.settings.controlSize = t.controlSize;
    if (typeof t.leftHand === 'boolean') d.settings.leftHand = t.leftHand;
    if (typeof t.fullscreen === 'boolean') d.settings.fullscreen = t.fullscreen;
    if (Number.isFinite(t.camDistance)) d.settings.camDistance = clamp(t.camDistance, 5, 14);
    for (const m of MISSIONS) {
      const r = s.records?.[m.id];
      if (r && Number.isFinite(r.stars) && Number.isFinite(r.best)) d.records[m.id] = { stars: r.stars, best: r.best };
    }
    if (MISSIONS.some((m) => m.id === s.lastMission)) d.lastMission = s.lastMission;
  } catch {
    // A corrupted save falls back to defaults.
  }
  return d;
}

export function loadSave(mobile: boolean): Save {
  try {
    return parseSave(localStorage.getItem(KEY), mobile);
  } catch {
    return defaultSave(mobile);
  }
}

export function writeSave(save: Save): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}
