// Offline and install support: registers the service worker and tracks whether the game is saved on the device.
import { useSyncExternalStore } from 'react';

export type Offline = 'unsupported' | 'checking' | 'ready';
interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const state = { offline: 'checking' as Offline, canInstall: false, installed: false, updated: false };
let snap = { ...state };
const subs = new Set<() => void>();
let deferred: InstallEvent | null = null;
const emit = () => { snap = { ...state }; subs.forEach((f) => f()); };

export function initPwa() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; state.canInstall = true; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; state.canInstall = false; state.installed = true; emit(); });
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) {
    state.offline = 'unsupported';
    emit();
    return;
  }
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { state.updated = true; emit(); } });
  const start = () => navigator.serviceWorker.register('./sw.js').catch(() => { state.offline = 'unsupported'; emit(); });
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  navigator.serviceWorker.ready.then(() => { state.offline = 'ready'; emit(); }).catch(() => {});
}

export async function promptInstall() {
  if (!deferred) return;
  const e = deferred;
  deferred = null;
  state.canInstall = false;
  emit();
  await e.prompt();
  await e.userChoice.catch(() => {});
}

export function isStandalone() {
  return (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) || (navigator as unknown as { standalone?: boolean }).standalone === true;
}
export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function usePwa() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap);
}
