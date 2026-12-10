import { useEffect, useRef, useState, useCallback } from 'react';
import { Game, Result } from '../game/Game';
import { loadSave } from '../game/storage';
import { MISSIONS } from '../game/missions';
import { GameCtx } from './common';
import { Hud } from './Hud';
import { Phone } from './Phone';
import { MapScreen } from './MapScreen';
import { PhoneIcon } from './Icons';
import { Touch, isTouchDevice } from './Touch';
import { WakeLock, enterFullscreen } from '../game/device';
import { MainMenu, SelectMode, Garage, Settings, Pause, ResultScreen } from './Screens';

type Screen = 'main' | 'select' | 'garage' | 'settings' | 'playing' | 'paused' | 'phone' | 'map' | 'result';

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState('');
  const [screen, setScreen] = useState<Screen>('main');
  const [result, setResult] = useState<Result | null>(null);
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const touch = useRef(isTouchDevice()).current;
  const wake = useRef<WakeLock | null>(null);
  const [portrait, setPortrait] = useState(() => typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches);
  const [hintOff, setHintOff] = useState(false);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(orientation: portrait)');
    const f = () => setPortrait(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  // Keep the screen awake while a mission is running on a phone or tablet.
  useEffect(() => {
    if (!touch) return;
    wake.current ??= new WakeLock();
    if (screen === 'playing') wake.current.acquire(); else wake.current.release();
  }, [screen, touch]);
  useEffect(() => () => wake.current?.dispose(), []);

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(canvas.current!, loadSave(isTouchDevice()));
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    const pauseToggle = () => {
      if (screenRef.current === 'playing') { g.setPaused(true); setScreen('paused'); }
      else if (screenRef.current === 'paused' || screenRef.current === 'phone' || screenRef.current === 'map') { g.setPaused(false); setScreen('playing'); }
    };
    const phoneToggle = () => {
      if (screenRef.current === 'playing') { g.setPaused(true); setScreen('phone'); }
      else if (screenRef.current === 'phone') { g.setPaused(false); setScreen('playing'); }
    };
    const mapToggle = () => {
      if (screenRef.current === 'playing') { g.setPaused(true); setScreen('map'); }
      else if (screenRef.current === 'map') { g.setPaused(false); setScreen('playing'); }
    };
    g.hooks = { pauseToggle, phoneToggle, mapToggle, result: (r) => { setResult(r); setScreen('result'); } };
    const unlock = () => g.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    const auto = () => { if (screenRef.current === 'playing') pauseToggle(); };
    document.addEventListener('visibilitychange', () => document.hidden && auto());
    window.addEventListener('blur', auto);
    const esc = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      if (['select', 'garage', 'settings'].includes(screenRef.current)) {
        if (screenRef.current === 'garage' || screenRef.current === 'settings') g.persist();
        g.audio.play('click');
        toMain();
      }
    };
    const toMain = () => {
      if (screenRef.current === 'garage') g.toAttract();
      setScreen('main');
    };
    window.addEventListener('keydown', esc);
    (window as unknown as { __game: Game }).__game = g;
    setGame(g);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('keydown', esc);
      window.removeEventListener('blur', auto);
      g.dispose();
    };
  }, []);

  if (error) {
    return (
      <div className="fatal">
        <h1>STREET LEGENDS 3D</h1>
        <p>This game needs WebGL 2, and your browser could not start it.</p>
        <small>{error}</small>
        <p>Try Chrome, Edge or Firefox with hardware acceleration turned on.</p>
      </div>
    );
  }

  const play = (id: string) => {
    if (!game) return;
    // Fullscreen, landscape lock and motion permission all need to start from this tap.
    if (touch && game.save.settings.fullscreen) void enterFullscreen();
    if (touch && game.save.settings.steering === 'tilt') void game.tilt.enable();
    game.start(id);
    setScreen('playing');
  };
  const goMain = () => {
    if (!game) return;
    game.toAttract();
    setScreen('main');
  };
  const go = (s: Screen) => {
    if (!game) return;
    if (s === 'garage') game.toGarage();
    else if (game.scene === 'garage') game.toAttract();
    setScreen(s);
  };
  const leaveGarage = () => go('main');
  const idx = result ? MISSIONS.findIndex((m) => m.id === result.mission.id) : -1;
  const nextId = idx >= 0 && idx < MISSIONS.length - 1 ? MISSIONS[idx + 1].id : null;
  const driving = screen === 'playing' || screen === 'paused' || screen === 'phone' || screen === 'map';

  return (
    <div className={'app screen-' + screen}>
      <canvas ref={canvas} className="stage" aria-label="3D city" />
      {game && (
        <GameCtx.Provider value={game}>
          {screen === 'main' && <MainMenu go={go} play={play} />}
          {screen === 'select' && <SelectMode back={() => go('main')} play={play} />}
          {screen === 'garage' && <Garage back={leaveGarage} bump={bump} />}
          {screen === 'settings' && <Settings back={() => go('main')} bump={bump} />}
          {(driving || screen === 'result') && <Hud game={game} />}
          {driving && (
            <button className="pause-corner" aria-label="Pause" onClick={() => game.hooks.pauseToggle()}>II</button>
          )}
          {driving && (
            <button className="phone-corner" aria-label="Phone (P)" onClick={() => game.hooks.phoneToggle()}><PhoneIcon /></button>
          )}
          {screen === 'map' && <MapScreen game={game} close={() => game.hooks.mapToggle()} />}
          {screen === 'phone' && <Phone game={game} close={() => game.hooks.phoneToggle()} />}
          {touch && portrait && !hintOff && (screen === 'main' || screen === 'playing') && (
            <div className="rotate-hint" role="note">Turn your phone sideways for the best view <button aria-label="Close tip" onClick={() => setHintOff(true)}>×</button></div>
          )}
          {screen === 'playing' && touch && <Touch game={game} onPause={() => game.hooks.pauseToggle()} />}
          {screen === 'paused' && (
            <Pause
              resume={() => { game.setPaused(false); setScreen('playing'); }}
              restart={() => { game.restart(); setScreen('playing'); }}
              quit={goMain}
            />
          )}
          {screen === 'result' && result && (
            <ResultScreen r={result} retry={() => play(result.mission.id)} next={nextId ? () => play(nextId) : null} quit={goMain} />
          )}
        </GameCtx.Provider>
      )}
    </div>
  );
}
