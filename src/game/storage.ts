import { CARS, PAINTS } from './cars';
import { MISSIONS } from './missions';
import { clamp } from '../engine/math';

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
}
export interface Record_ { stars: number; best: number }
export interface Save {
  garage: GarageConfig;
  settings: Settings;
  records: { [id: string]: Record_ };
  lastMission: string;
}

const KEY = 'street-legends-3d.v1';

export function defaultSave(mobile = false): Save {
  return {
    garage: { car: CARS[0].id, color: PAINTS[0] },
    settings: { volume: 0.7, engine: 0.7, muted: false, transmission: 'auto', quality: mobile ? 'low' : 'medium', camDistance: 8, traffic: 'normal', people: mobile ? 'few' : 'many' },
    records: {},
    lastMission: 'free',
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
    const t = s.settings ?? {};
    if (Number.isFinite(t.volume)) d.settings.volume = clamp(t.volume, 0, 1);
    if (Number.isFinite(t.engine)) d.settings.engine = clamp(t.engine, 0, 1);
    if (typeof t.muted === 'boolean') d.settings.muted = t.muted;
    if (['auto', 'manual'].includes(t.transmission)) d.settings.transmission = t.transmission;
    if (['low', 'medium', 'high'].includes(t.quality)) d.settings.quality = t.quality;
    if (['off', 'light', 'normal'].includes(t.traffic)) d.settings.traffic = t.traffic;
    if (['off', 'few', 'many'].includes(t.people)) d.settings.people = t.people;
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
