import { useEffect, useState } from 'react';
import type { Game } from '../game/Game';
import { TaxiIcon, BoxIcon, WalletIcon } from './Icons';

type App = 'home' | 'taxi' | 'delivery' | 'wallet';

const stars = (n: number) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

/** The phone: open it with P. The game waits while it is open. */
export function Phone({ game, close }: { game: Game; close: () => void }) {
  const [app, setApp] = useState<App>('home');
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const [time, setTime] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setTime(new Date()), 15000); return () => clearInterval(i); }, []);
  const j = game.jobs;
  const free = game.mission.mode === 'free';
  const clock = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const jobApp = (kind: 'taxi' | 'delivery') => {
    const online = j.mode === kind;
    const taxi = kind === 'taxi';
    const o = j.offer, a = j.active;
    return (
      <div className="app-body">
        <div className="app-head">
          <button className="back" onClick={() => setApp('home')} aria-label="Back">{'‹'}</button>
          <b>{taxi ? 'Taxi' : 'Delivery'}</b>
          <button className={'switch' + (online ? ' on' : '')} disabled={!free || !!a} onClick={() => { j.setMode(online ? 'off' : kind); game.audio.play('click'); refresh(); }}>
            {online ? 'ONLINE' : 'OFFLINE'}
          </button>
        </div>
        {!free && <p className="note">Jobs only work in Free Drive.</p>}
        {a && (
          <div className="card active">
            <small>{a.phase === 'boarding' ? 'Getting in' : a.phase === 'pickup' ? (taxi ? 'Going to pick up' : 'Going to collect') : (taxi ? 'On the way' : 'Delivering')}</small>
            <b>{a.who}</b>
            <p>{a.from.name} {'→'} {a.to.name}</p>
            <p>{a.metres} m  {'·'}  {a.fare} EGP</p>
            <button className="danger" onClick={() => { j.cancel(); refresh(); }}>Cancel job</button>
          </div>
        )}
        {!a && o && (
          <div className="card offer">
            <small>{taxi ? 'New ride request' : 'New delivery'}</small>
            <b>{o.fare} EGP</b>
            <p>{taxi ? o.who : o.who}: {o.from.name} {'→'} {o.to.name}</p>
            <p>{o.metres} m  {'·'}  {o.seconds} s</p>
            <div className="row">
              <button className="ok" onClick={() => { j.accept(); game.audio.play('click'); refresh(); }}>Accept</button>
              <button onClick={() => { j.decline(); refresh(); }}>Decline</button>
            </div>
          </div>
        )}
        {!a && !o && free && (
          <p className="note">{online ? 'Looking for requests. Close the phone and keep driving: a request will pop up.' : `Go online to get ${taxi ? 'ride requests' : 'delivery orders'}.`}</p>
        )}
        <p className="tip">{taxi ? 'Stop inside the green circle to pick up, then stop in the gold circle to drop off. Be quick for a bonus and drive carefully for 5 stars.' : 'Collect the order at the shop (you can walk there), then bring it to the address in time. Crashes cost you tips.'}</p>
      </div>
    );
  };

  const w = game.save.work;
  return (
    <div className="phone-wrap" role="dialog" aria-label="Phone" onPointerDown={(e) => e.stopPropagation()}>
      <div className="phone">
        <div className="notch" />
        <div className="status"><span>{clock}</span><span>{w.cash} EGP</span></div>
        {app === 'home' && (
          <div className="home">
            <div className="grid">
              <button onClick={() => setApp('taxi')}><span className="ic taxi"><TaxiIcon /></span>Taxi</button>
              <button onClick={() => setApp('delivery')}><span className="ic box"><BoxIcon /></span>Delivery</button>
              <button onClick={() => setApp('wallet')}><span className="ic wallet"><WalletIcon /></span>Wallet</button>
            </div>
            {(j.offer || j.active) && <div className="peek">{j.active ? `${j.active.kind === 'taxi' ? 'Ride' : 'Delivery'} in progress` : `New request: ${j.offer!.fare} EGP`}</div>}
          </div>
        )}
        {app === 'taxi' && jobApp('taxi')}
        {app === 'delivery' && jobApp('delivery')}
        {app === 'wallet' && (
          <div className="app-body">
            <div className="app-head"><button className="back" onClick={() => setApp('home')} aria-label="Back">{'‹'}</button><b>Wallet</b><span /></div>
            <div className="card big"><small>Balance</small><b>{w.cash} EGP</b></div>
            <div className="stats">
              <div><b>{w.rides}</b><small>Taxi rides</small></div>
              <div><b>{w.deliveries}</b><small>Deliveries</small></div>
              <div><b>{j.rating ? j.rating.toFixed(1) : '-'}</b><small>{j.rating ? stars(j.rating) : 'No ratings yet'}</small></div>
            </div>
          </div>
        )}
        <button className="homebar" onClick={() => (app === 'home' ? close() : setApp('home'))} aria-label={app === 'home' ? 'Close phone' : 'Home'} />
      </div>
      <button className="phone-close" onClick={close}>Close  (P)</button>
    </div>
  );
}
