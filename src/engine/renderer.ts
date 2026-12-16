import { Mat4, Vec3, mat4, multiply, perspective, lookAt, ortho, invert, identity } from './math';
import { MeshData, STRIDE } from './mesh';

export interface GpuMesh {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  count: number;
  center: Vec3;
  radius: number;
}

export interface DrawItem {
  mesh: GpuMesh;
  model?: Mat4;
  tint?: Vec3;
  alpha?: number;
}

export interface Frame {
  eye: Vec3;
  target: Vec3;
  fov: number;
  /** Near clip distance; the cockpit view needs a very small one. */
  near?: number;
  /** Lens shift in clip space, used to place the car beside menu panels. */
  shiftX?: number;
  shiftY?: number;
  studio: boolean;
  focus: Vec3;
  time: number;
  signals: [number, number, number, number, number, number];
  brake: number;
  /** Headlamp: position, forward direction (unit) and strength 0..1. Lights the road and walls ahead. */
  head?: { pos: Vec3; dir: Vec3; on: number };
  statics: GpuMesh[];
  items: DrawItem[];
  glow: DrawItem[];
  /** See-through parts (car windows), blended normally after everything solid. */
  glass?: DrawItem[];
  /** Unit vector towards the sun. Omitted: the golden-hour default. */
  sun?: Vec3;
}

export type Quality = 'low' | 'medium' | 'high';

const VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in float aMat;
uniform mat4 uModel, uViewProj, uLightVP;
out vec3 vPos, vNormal, vColor;
out vec4 vShadow;
flat out int vMat;
void main(){
  vec4 w = uModel * vec4(aPos,1.0);
  vPos = w.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  vMat = int(aMat + 0.5);
  vShadow = uLightVP * vec4(w.xyz + normalize(vNormal) * 0.08, 1.0);
  gl_Position = uViewProj * w;
}`;


const SKY_FN = `
uniform vec3 uSunDir;
#define SUN_DIR uSunDir
vec3 skyColor(vec3 d){
  float sh = uSunDir.y;
  float h = clamp(d.y, 0.0, 1.0);
  float kd = smoothstep(0.30, 0.75, sh);
  float kg = smoothstep(-0.16, 0.06, sh);
  vec3 H = mix(mix(vec3(0.07, 0.08, 0.16), vec3(0.98, 0.62, 0.44), kg), vec3(0.74, 0.84, 0.95), kd);
  vec3 M = mix(mix(vec3(0.035, 0.045, 0.11), vec3(0.50, 0.55, 0.76), kg), vec3(0.38, 0.58, 0.92), kd);
  vec3 T = mix(mix(vec3(0.012, 0.018, 0.06), vec3(0.13, 0.22, 0.47), kg), vec3(0.14, 0.33, 0.74), kd);
  vec3 c = mix(H, M, smoothstep(0.0, 0.22, h));
  c = mix(c, T, smoothstep(0.18, 0.75, h));
  float s = max(dot(d, SUN_DIR), 0.0);
  float up = smoothstep(-0.12, 0.05, sh);
  vec3 sunC = mix(vec3(1.0, 0.42, 0.18), vec3(1.0, 0.85, 0.6), kd);
  c += sunC * (pow(s, 8.0) * 0.28 + pow(s, 90.0) * 0.4) * up;
  // Sunset and dusk: a red and violet band on the horizon, strongest on the sun's side.
  float tw = smoothstep(-0.22, 0.0, sh) * (1.0 - smoothstep(0.0, 0.32, sh));
  vec2 hs = normalize(SUN_DIR.xz + 0.0001), hd = normalize(d.xz + 0.0001);
  float side = pow(max(dot(hs, hd), 0.0), 2.0);
  float band = (1.0 - smoothstep(0.0, 0.28, h));
  c += (vec3(0.62, 0.16, 0.08) * side + vec3(0.22, 0.08, 0.26) * (1.0 - side)) * band * tw;
  return c;
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vPos, vNormal, vColor;
in vec4 vShadow;
flat in int vMat;
uniform vec3 uCamPos, uTint;
uniform vec3 uHeadPos, uHeadDir;
uniform float uHeadOn;
uniform float uBrake, uAlpha, uStudio, uShadows, uShadowTexel, uFogFar;
uniform float uSignals[6];
uniform sampler2DShadow uShadowMap;
out vec4 outColor;
${SKY_FN}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float shadowFactor(float ndl){
  if (uShadows < 0.5) return 1.0;
  vec3 p = vShadow.xyz / vShadow.w * 0.5 + 0.5;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float bias = 0.0006 + 0.0012 * (1.0 - ndl);
  float s = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      s += texture(uShadowMap, vec3(p.xy + vec2(x, y) * uShadowTexel, p.z - bias));
  float edge = smoothstep(0.38, 0.5, max(abs(p.x - 0.5), abs(p.y - 0.5)));
  return mix(s / 9.0, 1.0, edge);
}
void main(){
  vec3 n = normalize(vNormal);
  vec3 base = vColor;
  float sh0 = uSunDir.y;
  float kd = smoothstep(0.30, 0.75, sh0);
  float kg = smoothstep(-0.16, 0.06, sh0);
  float night = 1.0 - smoothstep(-0.14, 0.08, sh0);
  vec3 view = normalize(uCamPos - vPos);
  float spec = 0.0, gloss = 0.0;
  vec3 emit = vec3(0.0);
  if (vMat == 1) { emit = base * uTint; base = vec3(0.0); }
  else if (vMat == 2 && abs(n.y) < 0.5) {
    float u = abs(n.x) > 0.5 ? vPos.z : vPos.x;
    float distc = length(uCamPos - vPos);
    vec2 cell = vec2(u / 2.6, (vPos.y - 4.6) / 3.2);
    vec2 f = fract(cell);
    float above = step(4.6, vPos.y);
    float inWin = step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.82) * above;
    float r = hash(floor(cell) + floor(vec2(abs(n.x) > 0.5 ? vPos.x : vPos.z) / 7.0));
    float nearF = clamp(1.0 - distc / 70.0, 0.0, 1.0);
    vec3 wall = base;
    // Brickwork, floor slab edges, weathering and grime on the wall.
    float row = floor(vPos.y * 6.0);
    float bc = u * 3.3 + mod(row, 2.0) * 0.5;
    float mortar = max(step(fract(vPos.y * 6.0), 0.1), step(fract(bc), 0.06));
    wall *= 1.0 + (hash(vec2(floor(bc), row)) - 0.5) * 0.10 * nearF - mortar * 0.10 * nearF;
    float slab = (step(f.y, 0.07) + step(0.93, f.y)) * above;
    wall *= 1.0 - slab * 0.16;
    float sill = step(0.17, f.y) * step(f.y, 0.22) * step(0.13, f.x) * step(f.x, 0.87) * above;
    wall *= 1.0 + sill * 0.28;
    float streak = step(0.72, hash(vec2(floor(u * 4.0), 3.0)));
    wall *= 1.0 - 0.11 * streak * hash(vec2(floor(u * 4.0), floor(vPos.y / 9.0)));
    wall *= 1.0 - 0.24 * smoothstep(12.0, 0.0, vPos.y) * (0.55 + 0.45 * hash(vec2(floor(u * 2.0), 7.0)));
    // Window glass reflects the sky, with a darker frame and a middle bar.
    vec3 refl = skyColor(reflect(-view, n));
    float fres = pow(1.0 - max(dot(n, view), 0.0), 3.0);
    vec3 glass = mix(vec3(0.05, 0.08, 0.14), refl, 0.30 + 0.45 * fres);
    float frame = inWin * (1.0 - step(0.20, f.x) * step(f.x, 0.80) * step(0.26, f.y) * step(f.y, 0.78));
    float bar = inWin * step(abs(f.x - 0.5), 0.022);
    glass = mix(glass, vec3(0.10, 0.10, 0.12), max(frame, bar) * 0.9);
    float litThr = mix(0.76, 0.34, night);
    float lit = step(litThr, r) * inWin;
    float fade = clamp(1.0 - (distc - 170.0) / 160.0, 0.0, 1.0);
    base = mix(mix(wall, glass, 0.36), mix(wall, glass, inWin), fade);
    float on = mix(0.22, 1.0, 1.0 - kd) * (0.8 + 0.5 * night);
    vec3 lamp = mix(vec3(1.0, 0.72, 0.38), vec3(0.65, 0.85, 1.0), step(0.93, r));
    emit = lamp * lit * (1.0 - max(frame, bar) * 0.8) * 0.62 * on * fade;
    gloss = inWin * fade * 0.30 * (1.0 - lit * 0.7); spec = 80.0;
  }
  else if (vMat == 3) { base *= uTint; spec = 90.0; gloss = 0.30; }
  else if (vMat == 4) { spec = 120.0; gloss = 0.45; }
  else if (vMat == 13) { spec = 40.0; gloss = 0.22; }
  else if (vMat == 14) { base *= uTint; }
  else if (vMat == 5) {
    float g = hash(floor(vPos.xz * 5.0));
    float patchy = hash(floor(vPos.xz / 6.0));
    float fade = clamp(1.0 - length(uCamPos - vPos) / 70.0, 0.0, 1.0);
    base *= 1.0 + (g - 0.5) * 0.22 * fade + (patchy - 0.5) * 0.05;
    spec = 24.0; gloss = 0.05;
  }
  else if (vMat == 6) { emit = base * (0.45 + uBrake * 1.2); base *= 0.15; }
  else if (vMat >= 7 && vMat <= 12) {
    float on = uSignals[vMat - 7];
    emit = base * mix(0.06, 1.35, on);
    base *= 0.08;
  }
  float ndl = max(dot(n, SUN_DIR), 0.0);
  float sh = ndl > 0.0 ? shadowFactor(ndl) : 1.0;
  float hy = n.y * 0.5 + 0.5;
  vec3 ambient = mix(mix(mix(vec3(0.05, 0.055, 0.10), vec3(0.09, 0.12, 0.24), hy),
                         mix(vec3(0.34, 0.28, 0.30), vec3(0.44, 0.50, 0.70), hy), kg),
                     mix(vec3(0.42, 0.42, 0.44), vec3(0.58, 0.68, 0.88), hy), kd);
  vec3 sunCol = mix(vec3(1.16, 0.88, 0.62), vec3(1.10, 1.02, 0.92), kd) * smoothstep(-0.02, 0.14, sh0);
  vec3 moonDir = normalize(vec3(-SUN_DIR.x, max(-SUN_DIR.y, 0.3), -SUN_DIR.z));
  vec3 sun = sunCol * ndl * sh + vec3(0.10, 0.15, 0.32) * night * max(dot(n, moonDir), 0.0);
  if (uStudio > 0.5) {
    ambient = mix(vec3(0.16, 0.14, 0.20), vec3(0.52, 0.56, 0.70), n.y * 0.5 + 0.5);
    sun = vec3(0.85, 0.82, 0.80) * ndl * sh + vec3(0.12, 0.45, 0.75) * pow(max(dot(n, normalize(vec3(-0.8, 0.3, -0.5))), 0.0), 2.0)
        + vec3(0.8, 0.2, 0.12) * pow(max(dot(n, normalize(vec3(0.7, 0.1, -0.75))), 0.0), 3.0);
  }
  vec3 col = base * (ambient + sun) + emit;
  if (uHeadOn > 0.001 && uStudio < 0.5) {
    // Two-lamp style headlight: a bright inner beam and a wide soft spill, fading with distance.
    vec3 toP = vPos - uHeadPos;
    float hd = length(toP);
    vec3 L = toP / max(hd, 0.001);
    float cd = dot(L, uHeadDir);
    float beam = smoothstep(0.86, 0.985, cd) * 0.9 + smoothstep(0.6, 0.93, cd) * 0.5;
    float att = clamp(1.0 - hd / 75.0, 0.0, 1.0);
    att = att * (1.0 / (1.0 + hd * 0.03));
    float lam = max(dot(n, -L), 0.0) * 0.8 + 0.2;
    col += base * vec3(1.0, 0.93, 0.76) * beam * att * lam * 11.0 * uHeadOn;
  }
  if (gloss > 0.0) {
    vec3 r = reflect(-view, n);
    float fres = pow(1.0 - max(dot(n, view), 0.0), 3.0);
    vec3 env = uStudio > 0.5 ? mix(vec3(0.03, 0.03, 0.06), vec3(0.75, 0.82, 1.0), smoothstep(0.25, 0.95, r.y)) : skyColor(r);
    col = mix(col, env, gloss * (0.12 + fres * 0.75));
    col += sunCol * pow(max(dot(r, SUN_DIR), 0.0), spec) * gloss * 1.8 * sh;
  }
  float dist = length(uCamPos - vPos);
  if (uStudio > 0.5) {
    col = mix(col, vec3(0.025, 0.03, 0.055), smoothstep(7.0, 22.0, length(vPos.xz)));
  } else {
    float fog = smoothstep(uFogFar * 0.28, uFogFar, dist);
    col = mix(col, skyColor(normalize(vec3(-view.x, 0.015, -view.z))), fog);
  }
  col = col / (1.0 + max(col - 0.85, 0.0) * 0.55);
  outColor = vec4(col, uAlpha);
}`;

const DEPTH_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uModel, uLightVP;
void main(){ gl_Position = uLightVP * uModel * vec4(aPos,1.0); }`;
const DEPTH_FRAG = `#version 300 es
precision mediump float;
void main(){}`;

const SKY_VERT = `#version 300 es
uniform mat4 uInvViewProj;
out vec4 vFar, vNear;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
  vNear = uInvViewProj * vec4(p, -1.0, 1.0);
  vFar = uInvViewProj * vec4(p, 1.0, 1.0);
  gl_Position = vec4(p, 0.9999, 1.0);
}`;
const SKY_FRAG = `#version 300 es
precision highp float;
in vec4 vFar, vNear;
uniform float uTime, uStudio;
out vec4 outColor;
${SKY_FN}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main(){
  vec3 d = normalize(vFar.xyz / vFar.w - vNear.xyz / vNear.w);
  if (uStudio > 0.5) {
    outColor = vec4(mix(vec3(0.025, 0.03, 0.055), vec3(0.09, 0.10, 0.17), smoothstep(-0.05, 0.35, d.y)), 1.0);
    return;
  }
  vec3 c = skyColor(d);
  float nightS = 1.0 - smoothstep(-0.14, 0.08, uSunDir.y);
  if (nightS > 0.01 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.35) * 90.0;
    vec2 id = floor(sp);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + hash(id) * 40.0);
    float star = step(0.985, hash(id)) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5)) * tw;
    c += vec3(0.9, 0.95, 1.0) * star * nightS * smoothstep(0.0, 0.2, d.y);
    vec3 md = normalize(vec3(-uSunDir.x, max(-uSunDir.y, 0.3), -uSunDir.z));
    float mdot = dot(d, md);
    c += vec3(0.85, 0.9, 1.0) * smoothstep(0.9988, 0.9993, mdot) * nightS;
    c += vec3(0.10, 0.14, 0.24) * pow(max(mdot, 0.0), 40.0) * nightS;
  }
  if (d.y > 0.02) {
    vec2 uv = d.xz / (d.y + 0.18) * 1.6 + vec2(uTime * 0.006, 0.0);
    float n = noise(uv) * 0.55 + noise(uv * 2.3) * 0.3 + noise(uv * 5.1) * 0.15;
    float cloud = smoothstep(0.52, 0.82, n) * smoothstep(0.02, 0.2, d.y);
    vec3 cc = mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.72, 0.62), smoothstep(0.30, 0.0, uSunDir.y));
    cc = mix(cc, vec3(0.10, 0.12, 0.2), nightS);
    c = mix(c, cc, cloud * 0.55);
  }
  c += vec3(1.0, 0.86, 0.62) * smoothstep(0.9993, 0.9997, dot(d, SUN_DIR)) * smoothstep(-0.05, 0.03, uSunDir.y);
  outColor = vec4(c, 1.0);
}`;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private main: WebGLProgram;
  private depth: WebGLProgram;
  private sky: WebGLProgram;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private skyVao: WebGLVertexArrayObject;
  private shadowTex: WebGLTexture | null = null;
  private shadowFbo: WebGLFramebuffer | null = null;
  private shadowSize = 0;
  private meshes = new Set<GpuMesh>();
  private proj = mat4();
  private view = mat4();
  private viewProj = mat4();
  private invViewProj = mat4();
  private lightProj = mat4();
  private sun: Vec3 = [0.5 / 0.8, 0.56 / 0.8, 0.36 / 0.8];
  private lightView = mat4();
  private lightVP = mat4();
  private ident = identity(mat4());
  private planes = new Float32Array(24);
  quality: Quality = 'medium';
  drawCalls = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.main = this.program(VERT, FRAG);
    this.depth = this.program(DEPTH_VERT, DEPTH_FRAG);
    this.sky = this.program(SKY_VERT, SKY_FRAG);
    this.skyVao = gl.createVertexArray()!;
    this.setQuality('medium');
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error('Shader error: ' + gl.getShaderInfoLog(s));
      }
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('Shader link error: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  private u(p: WebGLProgram, name: string) {
    let m = this.uniforms.get(p);
    if (!m) this.uniforms.set(p, (m = new Map()));
    let loc = m.get(name);
    if (loc === undefined) m.set(name, (loc = this.gl.getUniformLocation(p, name)));
    return loc;
  }

  upload(data: MeshData): GpuMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const buffer = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
    const sizes = [3, 3, 3, 1];
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      offset += size;
    });
    gl.bindVertexArray(null);
    const mesh = { vao, buffer, count: data.count, center: data.center, radius: data.radius };
    this.meshes.add(mesh);
    return mesh;
  }

  free(mesh: GpuMesh) {
    this.gl.deleteVertexArray(mesh.vao);
    this.gl.deleteBuffer(mesh.buffer);
    this.meshes.delete(mesh);
  }

  setQuality(q: Quality) {
    this.quality = q;
    const gl = this.gl;
    const size = q === 'low' ? 0 : q === 'medium' ? 1024 : 2048;
    if (size === this.shadowSize && this.shadowTex) return;
    if (this.shadowTex) gl.deleteTexture(this.shadowTex);
    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    this.shadowSize = size;
    const real = Math.max(size, 1);
    this.shadowTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, real, real, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    const scale = this.quality === 'low' ? Math.min(dpr, 1) * 0.7 : this.quality === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private extractPlanes(m: Mat4) {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const axis = i >> 1, sign = i & 1 ? -1 : 1;
      const a = m[3] + sign * m[axis], b = m[7] + sign * m[4 + axis];
      const c = m[11] + sign * m[8 + axis], d = m[15] + sign * m[12 + axis];
      const l = Math.hypot(a, b, c) || 1;
      p[i * 4] = a / l; p[i * 4 + 1] = b / l; p[i * 4 + 2] = c / l; p[i * 4 + 3] = d / l;
    }
  }

  private visible(m: GpuMesh) {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      if (p[i] * m.center[0] + p[i + 1] * m.center[1] + p[i + 2] * m.center[2] + p[i + 3] < -m.radius) return false;
    }
    return true;
  }

  render(f: Frame) {
    const gl = this.gl;
    this.resize();
    this.drawCalls = 0;
    const far = this.quality === 'low' ? 330 : this.quality === 'medium' ? 440 : 560;
    perspective(this.proj, f.fov, this.canvas.width / this.canvas.height, f.near ?? 0.5, 1500);
    this.proj[8] = -(f.shiftX ?? 0);
    this.proj[9] = -(f.shiftY ?? 0);
    lookAt(this.view, f.eye, f.target);
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);

    // Sun shadow map around the focus point, snapped to texels to stop shimmering.
    const shadows = this.shadowSize > 0;
    const half = f.studio ? 9 : 72;
    const texel = (half * 2) / Math.max(this.shadowSize, 1);
    this.sun = f.sun ?? [0.5 / 0.8, 0.56 / 0.8, 0.36 / 0.8];
    // Shadows follow the sun but never lie flatter than a low evening sun.
    const sy0 = Math.max(this.sun[1], 0.2), sl = Math.hypot(this.sun[0], sy0, this.sun[2]);
    const sx = this.sun[0] / sl, sy = sy0 / sl, sz = this.sun[2] / sl;
    lookAt(this.lightView, [sx * 160, sy * 160, sz * 160], [0, 0, 0]);
    const v = this.lightView;
    const lx = v[0] * f.focus[0] + v[4] * f.focus[1] + v[8] * f.focus[2] + v[12];
    const ly = v[1] * f.focus[0] + v[5] * f.focus[1] + v[9] * f.focus[2] + v[13];
    const lz = v[2] * f.focus[0] + v[6] * f.focus[1] + v[10] * f.focus[2] + v[14];
    const cx = Math.round(lx / texel) * texel, cy = Math.round(ly / texel) * texel;
    ortho(this.lightProj, cx - half, cx + half, cy - half, cy + half, -lz - 160, -lz + 160);
    multiply(this.lightVP, this.lightProj, this.lightView);

    if (shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth);
      gl.uniformMatrix4fv(this.u(this.depth, 'uLightVP'), false, this.lightVP);
      this.extractPlanes(this.lightVP);
      const model = this.u(this.depth, 'uModel');
      gl.uniformMatrix4fv(model, false, this.ident);
      for (const m of f.statics) if (this.visible(m)) this.draw(m);
      for (const it of f.items) {
        gl.uniformMatrix4fv(model, false, it.model ?? this.ident);
        this.draw(it.mesh);
      }
      for (const it of f.glass ?? []) {
        gl.uniformMatrix4fv(model, false, it.model ?? this.ident);
        this.draw(it.mesh);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.scene(f, far);
    gl.bindVertexArray(null);
  }

  /** Everything in view: the world, the items, the sky and the glow. Uses the current matrices. */
  private scene(f: Frame, far: number) {
    const gl = this.gl;
    const shadows = this.shadowSize > 0;
    gl.useProgram(this.main);
    gl.uniformMatrix4fv(this.u(this.main, 'uViewProj'), false, this.viewProj);
    gl.uniformMatrix4fv(this.u(this.main, 'uLightVP'), false, this.lightVP);
    gl.uniform3fv(this.u(this.main, 'uCamPos'), f.eye);
    gl.uniform3fv(this.u(this.main, 'uSunDir'), this.sun);
    gl.uniform1f(this.u(this.main, 'uBrake'), f.brake);
    gl.uniform3fv(this.u(this.main, 'uHeadPos'), f.head ? f.head.pos : [0, 0, 0]);
    gl.uniform3fv(this.u(this.main, 'uHeadDir'), f.head ? f.head.dir : [0, 0, 1]);
    gl.uniform1f(this.u(this.main, 'uHeadOn'), f.head ? f.head.on : 0);
    gl.uniform1f(this.u(this.main, 'uStudio'), f.studio ? 1 : 0);
    gl.uniform1f(this.u(this.main, 'uShadows'), shadows ? 1 : 0);
    gl.uniform1f(this.u(this.main, 'uShadowTexel'), 1 / Math.max(this.shadowSize, 1));
    gl.uniform1f(this.u(this.main, 'uFogFar'), far);
    gl.uniform1fv(this.u(this.main, 'uSignals[0]'), f.signals);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(this.u(this.main, 'uShadowMap'), 0);

    const model = this.u(this.main, 'uModel');
    const tint = this.u(this.main, 'uTint');
    const alpha = this.u(this.main, 'uAlpha');
    gl.uniformMatrix4fv(model, false, this.ident);
    gl.uniform3f(tint, 1, 1, 1);
    gl.uniform1f(alpha, 1);
    this.extractPlanes(this.viewProj);
    for (const m of f.statics) {
      const dist = Math.hypot(m.center[0] - f.eye[0], m.center[2] - f.eye[2]) - m.radius;
      if (dist < far && this.visible(m)) this.draw(m);
    }
    for (const it of f.items) {
      gl.uniformMatrix4fv(model, false, it.model ?? this.ident);
      gl.uniform3fv(tint, it.tint ?? [1, 1, 1]);
      this.draw(it.mesh);
    }

    // Sky is drawn last so hidden pixels are skipped by the depth test.
    gl.useProgram(this.sky);
    gl.uniformMatrix4fv(this.u(this.sky, 'uInvViewProj'), false, this.invViewProj);
    gl.uniform1f(this.u(this.sky, 'uTime'), f.time);
    gl.uniform3fv(this.u(this.sky, 'uSunDir'), this.sun);
    gl.uniform1f(this.u(this.sky, 'uStudio'), f.studio ? 1 : 0);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (f.glass && f.glass.length) {
      gl.useProgram(this.main);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const it of f.glass) {
        gl.uniformMatrix4fv(model, false, it.model ?? this.ident);
        gl.uniform3fv(tint, it.tint ?? [1, 1, 1]);
        gl.uniform1f(alpha, it.alpha ?? 0.5);
        this.draw(it.mesh);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (f.glow.length) {
      gl.useProgram(this.main);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      for (const it of f.glow) {
        gl.uniformMatrix4fv(model, false, it.model ?? this.ident);
        gl.uniform3fv(tint, it.tint ?? [1, 1, 1]);
        gl.uniform1f(alpha, it.alpha ?? 0.5);
        this.draw(it.mesh);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  /** Draw the world again from another eye into a small box of the screen (a mirror). Call after render(); `r` is in canvas pixels from the top left. */
  renderMirror(f: Frame, r: { x: number; y: number; w: number; h: number }, far = 220) {
    const gl = this.gl;
    const y = this.canvas.height - r.y - r.h;
    perspective(this.proj, f.fov, r.w / r.h, f.near ?? 0.3, 1500);
    this.proj[0] = -this.proj[0]; // a mirror shows the world left to right
    lookAt(this.view, f.eye, f.target);
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(r.x, y, r.w, r.h);
    gl.viewport(r.x, y, r.w, r.h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.scene(f, Math.min(far, this.quality === 'low' ? 220 : far));
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private draw(m: GpuMesh) {
    this.gl.bindVertexArray(m.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, m.count);
    this.drawCalls++;
  }

  dispose() {
    const gl = this.gl;
    for (const m of Array.from(this.meshes)) this.free(m);
    gl.deleteProgram(this.main);
    gl.deleteProgram(this.depth);
    gl.deleteProgram(this.sky);
    gl.deleteVertexArray(this.skyVao);
    gl.deleteTexture(this.shadowTex);
    gl.deleteFramebuffer(this.shadowFbo);
  }
}
