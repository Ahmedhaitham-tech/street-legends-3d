import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const js = execFileSync(process.env.ESBUILD || '/opt/npm-tools/node_modules/.bin/esbuild',
  ['preview/main.ts', '--bundle', '--minify', '--format=iife'], { encoding: 'utf8', maxBuffer: 1e8 });
const btn = (a, label) => `<button class="t" data-a="${a}">${label}</button>`;
writeFileSync('dist/street-legends-preview.html', `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Street Legends 3D - Preview</title>
<style>*{box-sizing:border-box;margin:0;padding:0;user-select:none;-webkit-user-select:none}html,body{height:100%;overflow:hidden;background:#0b0d14;color:#fff;font:600 13px system-ui,sans-serif}
canvas{position:fixed;inset:0;width:100%;height:100%;touch-action:none}button{background:#0b0d14b0;color:#fff;border:1px solid #ffffff40;border-radius:10px;padding:8px 12px;font:inherit;touch-action:none}
#top{position:fixed;top:10px;left:10px;right:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}#top b{color:#ff6a2b;margin-right:auto;text-shadow:0 1px 4px #000}
#hud{position:fixed;left:50%;bottom:88px;transform:translateX(-50%);text-align:center;text-shadow:0 2px 8px #000;pointer-events:none}#speed{font-size:48px;font-weight:900}
#bar{width:140px;height:7px;background:#0008;border-radius:4px;margin:auto;overflow:hidden}#nitro{height:100%;background:#27e0ff}
.pad{position:fixed;bottom:14px;display:flex;gap:8px}.t{width:62px;height:62px;font-size:15px}#l{left:10px}#r{right:10px}
#help{position:fixed;top:56px;left:10px;opacity:.85;text-shadow:0 1px 4px #000}#shift{position:fixed;right:10px;bottom:84px;gap:8px;display:none}#note{position:fixed;top:30%;width:100%;text-align:center;color:#ffcc33;text-shadow:0 1px 4px #000;pointer-events:none}#err{position:fixed;top:45%;width:100%;text-align:center}</style></head><body>
<canvas id="c"></canvas>
<div id="top"><b>STREET LEGENDS 3D · PREVIEW</b><button id="car">VORTEX GT</button><button id="paint">Color</button><button id="trans">Gearbox</button><button id="cam">Camera</button><button id="reset">Reset</button></div>
<div id="help">WASD / arrows · Space handbrake · Shift nitro · C camera · R reset</div>
<div id="hud"><div id="speed">0</div>km/h · gear <span id="gear">1</span><div id="bar"><div id="nitro"></div></div></div>
<div class="pad" id="l">${btn('left', '◀')}${btn('right', '▶')}</div>
<div class="pad" id="r">${btn('nitro', 'N2O')}${btn('brake', 'BRK')}${btn('throttle', 'GAS')}</div>
<div id="shift"><button class="t" id="down">GEAR −</button><button class="t" id="up">GEAR +</button></div><div id="note"></div><div id="err"></div><script>${js.replace(/<\/script/g, '<\\/script')}</script></body></html>`);
