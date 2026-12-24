import { useState, ReactNode } from 'react';
import { Btn, Logo, Stars, fmtTime, useGame } from './common';
import { CARS, PAINTS } from '../game/cars';
import { MISSIONS, Mode, missionById } from '../game/missions';
import type { Result } from '../game/Game';
import { Haptics, fullscreenSupported } from '../game/device';
import { isTouchDevice } from './Touch';
import { usePwa, promptInstall, isStandalone, isIos } from './pwa';

const MODES: { id: Mode; name: string; blurb: string }[] = [
  { id: 'free', name: 'Free Drive', blurb: 'No timer. Just you and the city.' },
  { id: 'race', name: 'Checkpoint Race', blurb: 'Hit every checkpoint before time runs out.' },
  { id: 'speed', name: 'Speed Challenge', blurb: 'Reach the target speed and hold it.' },
  { id: 'getaway', name: 'Getaway', blurb: 'The police are after you. Lose them, or stay free until the timer ends.' },
];

export function Panel({ title, onBack, children, wide }: { title: string; onBack?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <section className={'panel' + (wide ? ' wide' : '')}>
      <header>
        {onBack && <Btn onClick={onBack} kind="ghost" id="back">← Back</Btn>}
        <h2>{title}</h2>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function MainMenu({ go, play }: { go: (s: 'select' | 'garage' | 'settings') => void; play: (id: string) => void }) {
  const game = useGame();
  const last = missionById(game.save.lastMission);
  return (
    <section className="panel main">
      <Logo />
      <nav className="menu">
        <Btn id="play" kind="primary" onClick={() => play(last.id)} sub={last.name}>Play</Btn>
        <Btn id="modes" onClick={() => go('select')} sub="Free drive · race · speed">Select Mode</Btn>
        <Btn id="garage" onClick={() => go('garage')} sub={game.spec.name}>Garage</Btn>
        <Btn id="settings" onClick={() => go('settings')} sub="Sound · graphics · controls">Settings</Btn>
      </nav>
      <p className="tip">WASD / arrows drive · Space handbrake · Shift nitro · H horn · C camera · Esc pause</p>
    </section>
  );
}

export function SelectMode({ back, play }: { back: () => void; play: (id: string) => void }) {
  const game = useGame();
  const [mode, setMode] = useState<Mode>(game.mission.mode);
  const list = MISSIONS.filter((m) => m.mode === mode);
  return (
    <Panel title="Select Mode" onBack={back} wide>
      <div className="tabs" role="tablist">
        {MODES.map((m) => (
          <button key={m.id} id={'tab-' + m.id} role="tab" aria-selected={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => { game.audio.play('click'); setMode(m.id); }}>
            {m.name}
          </button>
        ))}
      </div>
      <p className="blurb">{MODES.find((m) => m.id === mode)!.blurb}</p>
      <div className="cards">
        {list.map((m) => {
          const rec = game.save.records[m.id];
          return (
            <button key={m.id} id={'mission-' + m.id} className="card mission" onPointerEnter={() => game.audio.play('hover')} onClick={() => { game.audio.play('click'); play(m.id); }}>
              <span className={'diff ' + m.difficulty.toLowerCase()}>{m.difficulty}</span>
              <b>{m.name}</b>
              <em>{m.brief}</em>
              <footer>
                {m.mode === 'free' ? <span>Unlimited</span> : <Stars n={rec?.stars ?? 0} />}
                {rec && <span className="best">Best {fmtTime(rec.best)}</span>}
                <span className="go">START ▶</span>
              </footer>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

function Bar({ label, v }: { label: string; v: number }) {
  return (
    <div className="stat"><span>{label}</span><div><i style={{ width: v + '%' }} /></div></div>
  );
}

export function Garage({ back, bump }: { back: () => void; bump: () => void }) {
  const game = useGame();
  const g = game.save.garage;
  const [saved, setSaved] = useState(false);
  const change = (patch: Partial<typeof g>) => {
    Object.assign(g, patch);
    game.persist();
    setSaved(false);
    bump();
  };
  const save = () => {
    game.audio.play('save');
    setSaved(game.persist());
    setTimeout(back, 350);
  };
  return (
    <Panel title="Garage" onBack={back}>
      <h3>Vehicle</h3>
      <div className="cars">
        {CARS.map((c) => (
          <button key={c.id} id={'car-' + c.id} className={'card car' + (g.car === c.id ? ' on' : '')} onPointerEnter={() => game.audio.play('hover')} onClick={() => { game.audio.play('click'); change({ car: c.id }); }}>
            <b>{c.name}</b>
            <em>{c.tagline}</em>
            <Bar label="SPEED" v={c.stats.speed} />
            <Bar label="ACCEL" v={c.stats.accel} />
            <Bar label="HANDLING" v={c.stats.handling} />
          </button>
        ))}
      </div>
      <h3>Paint</h3>
      <div className="swatches">
        {PAINTS.map((p) => (
          <button key={p} className={'swatch' + (g.color.toLowerCase() === p ? ' on' : '')} style={{ background: p }} aria-label={'Paint ' + p} onClick={() => { game.audio.play('click'); change({ color: p }); }} />
        ))}
        <label className="swatch custom" title="Custom colour">
          <input type="color" value={g.color} onChange={(e) => change({ color: e.target.value })} aria-label="Custom colour" />
        </label>
      </div>
      <p className="tip">Drag the car to rotate it. Changes are saved on this device.</p>
      <Btn id="save" kind="primary" onClick={save}>{saved ? 'Saved ✓' : 'Save & Back'}</Btn>
    </Panel>
  );
}

function Slider({ label, value, min = 0, max = 1, step = 0.05, onChange, show }: { label: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; show: string }) {
  return (
    <label className="row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} aria-label={label} />
      <output>{show}</output>
    </label>
  );
}

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const game = useGame();
  return (
    <div className="row">
      <span>{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => { game.audio.play('click'); onChange(v); }}>{text}</button>
        ))}
      </div>
    </div>
  );
}

export function Settings({ back, bump }: { back: () => void; bump: () => void }) {
  const game = useGame();
  const s = game.save.settings;
  const pwa = usePwa();
  const touch = isTouchDevice();
  const [tiltMsg, setTiltMsg] = useState('');
  const set = (patch: Partial<typeof s>) => {
    Object.assign(s, patch);
    game.applySettings();
    game.persist();
    bump();
  };
  return (
    <Panel title="Settings" onBack={() => { game.persist(); back(); }}>
      <h3>Sound</h3>
      <Slider label="Master volume" value={s.volume} onChange={(v) => set({ volume: v })} show={Math.round(s.volume * 100) + '%'} />
      <Slider label="Engine volume" value={s.engine} onChange={(v) => set({ engine: v })} show={Math.round(s.engine * 100) + '%'} />
      <Seg label="Mute" value={s.muted ? 'on' : 'off'} options={[['off', 'Sound on'], ['on', 'Muted']]} onChange={(v) => set({ muted: v === 'on' })} />
      <h3>Driving</h3>
      <Seg label="Gearbox" value={s.transmission} options={[['auto', 'Automatic'], ['manual', 'Manual']]} onChange={(v) => set({ transmission: v })} />
      <Slider label="Camera distance" value={s.camDistance} min={5} max={14} step={1} onChange={(v) => set({ camDistance: v })} show={s.camDistance + ' m'} />
      <Seg label="Traffic" value={s.traffic} options={[['off', 'Off'], ['light', 'Light'], ['normal', 'Normal']]} onChange={(v) => set({ traffic: v })} />
      <Seg label="Mirrors" value={s.mirrors} options={[['off', 'Off'], ['cockpit', 'Cockpit'], ['all', 'All views']]} onChange={(v) => set({ mirrors: v })} />
      <Seg label="Police" value={s.police ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']]} onChange={(v) => set({ police: v === 'on' })} />
      <Seg label="People" value={s.people} options={[['off', 'Off'], ['few', 'Few'], ['many', 'Many']]} onChange={(v) => set({ people: v })} />
      <h3>Graphics</h3>
      <Seg label="Quality" value={s.quality} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} onChange={(v) => set({ quality: v })} />
      <p className="tip">Low turns off shadows and lowers resolution. Use it on phones and older laptops. Traffic and people changes apply the next time you start.</p>
      {touch && (
        <>
          <h3>Phone &amp; tablet</h3>
          <Seg label="Steering" value={s.steering} options={[['wheel', 'Wheel'], ['buttons', 'Buttons'], ['tilt', 'Tilt']]} onChange={async (v) => {
            if (v === 'tilt') {
              const r = await game.tilt.enable();
              if (r !== 'ok') {
                setTiltMsg(r === 'denied' ? 'Motion access was refused. Allow it in your browser settings, then try again.' : 'This device or browser has no motion sensor (it also needs the https web address).');
                set({ steering: 'buttons' });
                return;
              }
              setTiltMsg('Hold the phone like a steering wheel. Tap the ⟲ button in the game to set "straight".');
            } else setTiltMsg('');
            set({ steering: v });
          }} />
          {s.steering === 'tilt' && <Slider label="Tilt sensitivity" value={s.tiltSens} min={0.5} max={1.8} step={0.1} onChange={(v) => set({ tiltSens: v })} show={s.tiltSens.toFixed(1) + '×'} />}
          {tiltMsg && <p className="tip">{tiltMsg}</p>}
          <Seg label="Vibration" value={s.haptics ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']]} onChange={(v) => { set({ haptics: v === 'on' }); if (v === 'on') game.haptics.buzz(40); }} />
          {!Haptics.supported() && <p className="tip">This browser has no vibration support (iPhone Safari does not).</p>}
          <Seg label="Button size" value={s.controlSize} options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} onChange={(v) => set({ controlSize: v })} />
          <Seg label="Layout" value={s.leftHand ? 'left' : 'right'} options={[['right', 'Gas on right'], ['left', 'Gas on left']]} onChange={(v) => set({ leftHand: v === 'left' })} />
          {fullscreenSupported() && <Seg label="Fullscreen" value={s.fullscreen ? 'on' : 'off'} options={[['on', 'On play'], ['off', 'Off']]} onChange={(v) => set({ fullscreen: v === 'on' })} />}
          <p className="tip">The screen stays awake while you drive. Fullscreen also turns the phone to landscape on Android.</p>
        </>
      )}
      <h3>Offline &amp; install</h3>
      <p className="tip" id="offline-status">
        {pwa.offline === 'ready' && '✓ Saved on this device. The game works with no internet.'}
        {pwa.offline === 'checking' && 'Saving the game for offline use… keep this page open for a few seconds.'}
        {pwa.offline === 'unsupported' && 'Offline mode needs the game opened from its https web address in a modern browser (not from a file).'}
      </p>
      {pwa.updated && (
        <div className="row"><span>A new version was installed.</span><Btn id="reload" onClick={() => location.reload()}>Reload</Btn></div>
      )}
      {pwa.canInstall && <Btn id="install" kind="primary" onClick={() => void promptInstall()}>Install app</Btn>}
      {!pwa.canInstall && (pwa.installed || isStandalone()) && <p className="tip">✓ Installed as an app.</p>}
      {!pwa.canInstall && !pwa.installed && !isStandalone() && (
        <p className="tip">{isIos() ? 'To install on iPhone or iPad: tap Share, then "Add to Home Screen".' : 'To install: open your browser menu and choose "Install app" or "Add to Home screen".'}</p>
      )}
      <h3>Controls</h3>
      <table className="keys"><tbody>
        {[['W / ↑', 'Accelerate'], ['S / ↓', 'Brake, then reverse'], ['A D / ← →', 'Steer'], ['Space', 'Handbrake'], ['F', 'Open doors and garages; get out of the car / back in (Free Drive)'], ['Shift', s.transmission === 'manual' ? 'Gear change (with O / L)' : 'Nitro'], ['Shift + O / L', 'Manual: gear up / down (nitro is N)'], ['H', 'Horn: tap for a short honk, hold for a long one (+ headlight flash; people wave, jump or shake a fist)'], ['C', 'Change camera'], ['R', 'Reset onto the road'], ['+ / −', 'Camera distance'], ['M', 'Mirrors: off / cockpit / all views'], ['T', 'Time of day: cycle / sunset / day / night'], ['L', 'Headlights: auto / on / off'], ['P', 'Phone: taxi and delivery jobs'], ['Tab', 'Open the city map (or click the minimap); set a waypoint'], ['Y / X', 'Accept / decline a job request'], ['Esc', 'Pause']].map(([k, v]) => (
          <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>
        ))}
      </tbody></table>
    </Panel>
  );
}

export function Pause({ resume, restart, quit }: { resume: () => void; restart: () => void; quit: () => void }) {
  const game = useGame();
  return (
    <div className="modal">
      <section className="dialog" role="dialog" aria-label="Paused">
        <h2>Paused</h2>
        <p>{game.mission.name}</p>
        <Btn id="resume" kind="primary" onClick={resume}>Resume</Btn>
        <Btn id="restart" onClick={restart}>Restart</Btn>
        <Btn id="quit" kind="danger" onClick={quit}>Main Menu</Btn>
      </section>
    </div>
  );
}

export function ResultScreen({ r, retry, next, quit }: { r: Result; retry: () => void; next: (() => void) | null; quit: () => void }) {
  return (
    <div className="modal">
      <section className={'dialog result ' + (r.won ? 'won' : 'lost')} role="dialog" aria-label="Result">
        <small>{r.mission.name}</small>
        <h2>{r.won ? (r.mission.mode === 'getaway' ? (r.stars >= 3 ? 'You Got Away' : 'You Survived') : 'Mission Complete') : r.busted ? 'BUSTED' : "Time's Up"}</h2>
        {r.busted && <p className="blurb">The police caught you. Next time keep moving.</p>}
        {r.won && <Stars n={r.stars} />}
        <dl>
          <div><dt>Time</dt><dd>{fmtTime(r.time)}</dd></div>
          <div><dt>Top speed</dt><dd>{Math.round(r.topSpeed)} km/h</dd></div>
          <div><dt>Distance</dt><dd>{(r.distance / 1000).toFixed(2)} km</dd></div>
          {r.hits > 0 && <div><dt>People bumped</dt><dd>{r.hits}</dd></div>}
          {r.won && <div><dt>Best</dt><dd>{fmtTime(r.best)}{r.newBest ? ' · NEW' : ''}</dd></div>}
        </dl>
        <Btn id="retry" kind="primary" onClick={retry}>{r.won ? 'Play Again' : 'Try Again'}</Btn>
        {next && r.won && <Btn id="next" onClick={next}>Next Mission</Btn>}
        <Btn id="quit" kind="danger" onClick={quit}>Main Menu</Btn>
      </section>
    </div>
  );
}
