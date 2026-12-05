/** Ambient silk-cloud horizon behind the empty workspace state.
 * Long, low-frequency atmospheric swells drift slowly across a calm central basin,
 * responding gently to pointer movement without visual chatter.
 * With reduced motion the renderer draws a tranquil still frame.
 */
import { getActivity, subscribeActivity } from "./activity-state";

export interface CloudSeaOptions {
  /** Horizon height, as a fraction of the canvas from the top. */
  horizon?: number;
  /** The gradient's SVG, whose SMIL clock the cloud colours follow. */
  gradient?: () => SVGSVGElement | null;
}

export interface CloudSea {
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const CLOUD_VOLUME = `#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D uNoise;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uDrift;      // slow wind displacement across the cloud deck
uniform float uHorizon;   // fraction of the height, from the top
uniform float uDark;
uniform int uSteps;
uniform vec3 uTintL;
uniform vec3 uTintM;
uniform vec3 uTintR;

out vec4 outColor;

const float F = 1.65;
const float TOP = 0.0;
const float BOTTOM = -1.85;
const float CAM_Y = 0.58;
const vec3 SUN = vec3(0.34, 0.84, 0.42);

// Broad spatial scale avoids choppy, fragmented cloudlets.
float n3(vec3 p) { return texture(uNoise, p * 0.034).r; }

float fbm(vec3 p, int oct) {
  float s = 0.0, a = 0.56, w = 0.0;
  for (int i = 0; i < 3; i++) {
    if (i >= oct) break;
    s += a * n3(p);
    w += a;
    p = p * 1.82 + vec3(3.7, 1.1, 2.3);
    a *= 0.42;
  }
  return s / w;
}

/* Wide, slow-breathing sky clearings between long cloud banks. */
float openings(vec3 q) {
  float c = n3(vec3(q.x * 0.16, 7.0 + uTime * 0.008, q.z * 0.16));
  return smoothstep(0.32, 0.70, c);
}

/* Smooth laminar flow with gentle large-radius eddies. */
vec3 advect(vec3 p) {
  vec3 q = p + uDrift;
  vec2 warp = vec2(
    n3(q * 0.42 + vec3(0.0, 0.0, uTime * 0.018)),
    n3(q * 0.42 + vec3(4.2, 2.1, uTime * 0.015))
  ) - 0.5;
  q.xz += warp * 0.42;
  return q;
}

/* Sculptural, wide-span stratus swells with soft edges. */
float shape(vec3 q, float h, float open, int oct) {
  float f = fbm(q * vec3(0.46, 1.75, 0.78), oct);
  float threshold = mix(0.46, 0.60, h) + (1.0 - open) * 0.10;
  return clamp((f - threshold) * 3.6, 0.0, 1.0);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;

  vec2 q = (frag - 0.5 * uRes) / uRes.y;
  float pitch = atan((0.5 - uHorizon) / F);
  vec3 rd = normalize(vec3(q, F));
  float cp = cos(pitch), sp = sin(pitch);
  rd = vec3(rd.x, rd.y * cp - rd.z * sp, rd.y * sp + rd.z * cp);
  vec3 ro = vec3(0.0, CAM_Y, 0.0);

  vec4 sum = vec4(0.0);
  float tEntry = 60.0;

  if (rd.y < -0.0008) {
    float t0 = (TOP - ro.y) / rd.y;
    float t1 = min((BOTTOM - ro.y) / rd.y, t0 + 8.5);
    tEntry = t0;
    float t = t0 + 0.5 * max(0.06, 0.042 * t0);
    for (int i = 0; i < 56; i++) {
      if (i >= uSteps || sum.a > 0.96 || t > t1 || t > 17.0) break;
      vec3 p = ro + rd * t;
      float dt = max(0.06, 0.042 * t);
      vec3 qq = advect(p);
      float h = clamp((p.y - BOTTOM) / (TOP - BOTTOM), 0.0, 1.0);
      float open = openings(qq);
      float den = shape(qq, h, open, t < 4.5 ? 3 : 2);
      if (den > 0.005) {
        float d1 = shape(qq + SUN * 0.11, clamp(h + SUN.y * 0.11 / (TOP - BOTTOM), 0.0, 1.0), open, 2);
        float d2 = shape(qq + SUN * 0.28, clamp(h + SUN.y * 0.28 / (TOP - BOTTOM), 0.0, 1.0), open, 1);
        float sunlit = exp(-(d1 * 0.08 + d2 * 0.14) * 15.0);
        float light = clamp(0.62 * sunlit + 0.44 * (0.32 + 0.68 * h) - 0.10 * den, 0.0, 1.0);
        light = mix(light, 0.64, smoothstep(3.5, 9.5, t));
        float a = 1.0 - exp(-den * dt * 4.4);
        sum += vec4(vec3(light) * a, a) * (1.0 - sum.a);
      }
      t += dt;
    }
  }

  vec3 tint = uv.x < 0.65
    ? mix(uTintL, uTintM, smoothstep(0.0, 0.65, uv.x))
    : mix(uTintM, uTintR, smoothstep(0.65, 1.0, uv.x));

  float lit = sum.a > 0.001 ? sum.r / sum.a : 0.0;
  float glow = smoothstep(0.12, 0.92, lit);
  vec3 dayCol = mix(tint, vec3(1.0), mix(0.06, 0.24, glow));
  vec3 nightCol = tint * mix(0.76, 1.04, glow);
  vec3 col = mix(dayCol, nightCol, uDark);

  float far = 1.0 - smoothstep(2.8, 9.5, tEntry);
  float cover = sum.a * mix(mix(0.32, 0.20, uDark), 1.0, far) * smoothstep(0.10, 0.56, uv.y);
  float alpha = cover * mix(mix(0.74, 0.90, uDark), 1.0, lit) * mix(0.38, 0.25, uDark);
  outColor = vec4(col, alpha);
}`;

// Render airy, wide-wavelength silk ribbons blended with a soft atmospheric veil.
const GRATING = `#version 300 es
precision highp float;
uniform sampler2D uCloud;
uniform sampler2D uFlow;
uniform vec2 uDisplay;
uniform float uCssHeight;
uniform float uDark;
uniform float uTime;
out vec4 outColor;

float filament(float phase, float aa, float halfWidth) {
  float distanceToLine = abs(fract(phase + 0.5) - 0.5);
  return 1.0 - smoothstep(halfWidth - aa * 0.5, halfWidth + aa * 0.5, distanceToLine);
}

vec4 smoothCloud(vec2 uv, int level) {
  vec2 size = vec2(textureSize(uCloud, level));
  vec2 pos = uv * size - 0.5;
  vec2 f = fract(pos), g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 lo = w0 + w1, hi = 1.0 - lo;
  vec2 a = (floor(pos) - 0.5 + w1 / lo) / size;
  vec2 b = (floor(pos) + 1.5 + w3 / hi) / size;
  float lod = float(level);
  return mix(mix(textureLod(uCloud, a, lod), textureLod(uCloud, vec2(b.x, a.y), lod), hi.x),
             mix(textureLod(uCloud, vec2(a.x, b.y), lod), textureLod(uCloud, b, lod), hi.x), hi.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uDisplay;
  vec2 px = gl_FragCoord.xy * (uCssHeight / uDisplay.y);
  float aspect = uDisplay.x / uDisplay.y;

  // A wide, gentle arch without high-frequency sine ripples.
  float x = (uv.x - 0.5) * aspect;
  float arch = 0.54 + 0.032 * cos(x * 1.65 - 0.25);
  float dy = uv.y - arch;
  float ridgeBand = exp(-x * x / (0.62 * 0.62));
  float shoulder = ridgeBand * exp(-dy * dy / 0.045);
  float bend = 0.028 * shoulder * tanh(dy / 0.11);
  vec2 streamUV = vec2(uv.x, uv.y - bend);

  // Sample a higher, broader mip level so contours follow only grand forms.
  float fieldScale = float(textureSize(uCloud, 0).y) / uCssHeight;
  int level = max(1, int(round(log2(max(1.0, 28.0 * fieldScale)))));
  vec4 cloud = smoothCloud(streamUV, level);
  float relief = cloud.a;
  float wake = (texture(uFlow, vec2(uv.x, 1.0 - uv.y)).r * 255.0 - 128.0) / 127.0;
  float crest = clamp(relief / mix(0.38, 0.25, uDark), 0.0, 1.0);

  // Calm negative-space basin behind the centred logo, title, and CTA button.
  vec2 centerDelta = vec2((uv.x - 0.5) * aspect * 0.85, (uv.y - 0.53) * 1.15);
  float centerCalm = mix(0.42, 1.0, smoothstep(0.04, 0.42, dot(centerDelta, centerDelta)));

  // Long, unhurried oceanic swell instead of choppy short waves.
  float arc = px.x * 0.0028 + px.y * 0.0014 + 0.42 * sin(px.x * 0.0016 + uTime * 0.07) - uTime * 0.13;
  float swell = sin(arc);
  float surfaceHeight = (36.0 * crest + wake * (7.0 + 14.0 * crest)) * (1.0 + 0.11 * swell);

  // Generous 13.5 px ribbon spacing gives calm, architectural breathing room.
  const float spacing = 13.5;
  float phase = (streamUV.y * uCssHeight - surfaceHeight) / spacing;
  float frequency = length(vec2(dFdx(phase), dFdy(phase)));
  float density = frequency * (uDisplay.y / uCssHeight) * spacing;
  float aa = clamp(fwidth(phase) * 1.15, 0.018, 0.42);
  float strand = filament(phase, aa, clamp(0.085 * density, 0.032, 0.16));

  float edgeFade = smoothstep(0.02, 0.20, uv.y) * smoothstep(0.99, 0.82, uv.y);
  float heightRatio = clamp(surfaceHeight / 58.0, 0.0, 1.0);
  float opacity = mix(0.08, 0.62, smoothstep(0.55, 1.45, density)) * centerCalm;
  float lineAlpha = strand * opacity * edgeFade;

  float pale = smoothstep(0.08, 0.72, (1.0 - uv.y) * (1.0 - 0.30 * relief));
  float peak = smoothstep(0.10, 0.76, heightRatio);
  float sheen = peak * (0.38 + 0.62 * smoothstep(-0.2, 0.92, cos(arc)));
  vec3 ink = mix(cloud.rgb, vec3(1.0), 0.14 * pale + 0.15 * heightRatio + 0.30 * sheen);

  // Soft silk glow + subtle volumetric mist between ribbons so it reads as smooth cloud light.
  float distanceToLine = abs(fract(phase + 0.5) - 0.5);
  float halo = edgeFade * opacity * (0.08 + 0.14 * sheen) * exp(-10.0 * distanceToLine * distanceToLine);
  float mist = edgeFade * crest * mix(0.09, 0.13, uDark) * mix(0.68, 1.0, centerCalm);

  float support = clamp(halo + mist, 0.0, 1.0) * (1.0 - lineAlpha);
  vec3 haloTint = mix(cloud.rgb, ink, 0.32);
  float cloudOpacity = mix(0.26, 0.24, uDark);
  outColor = cloudOpacity * vec4(ink * lineAlpha + haloTint * support, lineAlpha + support);
}`;

/* ------------------------------------------------------------------ */
/* Noise volume                                                        */
/* ------------------------------------------------------------------ */

/** Tileable value noise: `period` lattice cells across a `size`³ texture. */
function noiseVolume(size = 64, period = 12): Uint8Array {
  const lattice = new Float32Array(period ** 3);
  let seed = 0x2f6b3a1d;

  for (let i = 0; i < lattice.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    lattice[i] = seed / 4294967296;
  }
  const at = (x: number, y: number, z: number) =>
    lattice[((z % period) * period + (y % period)) * period + (x % period)];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const out = new Uint8Array(size ** 3);
  const k = period / size;

  for (let z = 0; z < size; z++) {
    const fz = (z + 0.5) * k;
    const z0 = Math.floor(fz);
    const wz = fade(fz - z0);
    const z1 = z0 + 1;

    for (let y = 0; y < size; y++) {
      const fy = (y + 0.5) * k;
      const y0 = Math.floor(fy);
      const wy = fade(fy - y0);
      const y1 = y0 + 1;

      for (let x = 0; x < size; x++) {
        const fx = (x + 0.5) * k;
        const x0 = Math.floor(fx);
        const wx = fade(fx - x0);
        const x1 = x0 + 1;
        const a = at(x0, y0, z0) + (at(x1, y0, z0) - at(x0, y0, z0)) * wx;
        const b = at(x0, y1, z0) + (at(x1, y1, z0) - at(x0, y1, z0)) * wx;
        const c = at(x0, y0, z1) + (at(x1, y0, z1) - at(x0, y0, z1)) * wx;
        const d = at(x0, y1, z1) + (at(x1, y1, z1) - at(x0, y1, z1)) * wx;
        const v = a + (b - a) * wy + (c + (d - c) * wy - (a + (b - a) * wy)) * wz;

        out[(z * size + y) * size + x] = Math.round(v * 255);
      }
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Palette harmonised with Happiest's iris / mist / seafoam accents    */
/* ------------------------------------------------------------------ */

type RGB = [number, number, number];

const IRIS: RGB = [0.690, 0.624, 0.965];   // soft lavender-violet
const MIST: RGB = [0.545, 0.690, 0.922];   // calm cornflower mist
const SEAFOAM: RGB = [0.525, 0.855, 0.839]; // gentle aqua horizon

/* Slow 18 s colour breathing across the horizon. */
const STOPS: RGB[][] = [
  [IRIS, MIST, SEAFOAM, IRIS],
  [MIST, SEAFOAM, IRIS, MIST],
  [SEAFOAM, IRIS, MIST, SEAFOAM],
];
const CYCLE = 18;

const mix3 = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const stopAt = (k: number, phase: number): RGB => {
  const x = phase * 3;
  const i = Math.min(2, Math.floor(x));

  return mix3(STOPS[k][i], STOPS[k][i + 1], x - i);
};

const gradientAt = (g: number, phase: number): RGB =>
  g < 0.5
    ? mix3(stopAt(0, phase), stopAt(1, phase), g * 2)
    : mix3(stopAt(1, phase), stopAt(2, phase), g * 2 - 1);

const ALONG = { left: 0.125, mid: 0.5, right: 0.825 };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type);

  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    // eslint-disable-next-line no-console
    console.warn("cloud sea shader:", gl.getShaderInfoLog(s));
    gl.deleteShader(s);

    return null;
  }

  return s;
}

/* ------------------------------------------------------------------ */
/* One WebGL2 layer                                                    */
/* ------------------------------------------------------------------ */

interface Layer {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
  resizeFlow(cols: number, rows: number): void;
  uploadFlow(bytes: Uint8Array, cols: number, rows: number): void;
  resize(width: number, height: number, quality: number): void;
  draw(cssHeight: number, dark: number, time: number): void;
  destroy(): void;
}

function makeLayer(canvas: HTMLCanvasElement, frag: string, noise: Uint8Array): Layer | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });

  if (!gl || gl.isContextLost()) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  if (!vs) return null;
  const link = (source: string) => {
    const fs = compile(gl, gl.FRAGMENT_SHADER, source);
    if (!fs) return null;
    const prog = gl.createProgram();
    if (prog) {
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
    }
    gl.deleteShader(fs);
    if (prog && gl.getProgramParameter(prog, gl.LINK_STATUS)) return prog;
    if (prog) console.warn("cloud program:", gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  };
  const program = link(frag);
  const grating = link(GRATING);
  gl.deleteShader(vs);
  if (!program || !grating) {
    gl.deleteProgram(program);
    gl.deleteProgram(grating);
    return null;
  }

  const cloudTex = gl.createTexture();
  const cloudBuffer = gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, cloudTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, cloudBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cloudTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(grating);
  const display = gl.getUniformLocation(grating, "uDisplay");
  const height = gl.getUniformLocation(grating, "uCssHeight");
  const theme = gl.getUniformLocation(grating, "uDark");
  const waveTime = gl.getUniformLocation(grating, "uTime");
  gl.uniform1i(gl.getUniformLocation(grating, "uCloud"), 2);
  gl.uniform1i(gl.getUniformLocation(grating, "uFlow"), 1);
  let fieldW = 1;
  let fieldH = 1;

  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");

  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const size = Math.round(Math.cbrt(noise.length));
  const noiseTex = gl.createTexture();

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, noiseTex);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, size, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, noise);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);

  const flowTex = gl.createTexture();

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, flowTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.useProgram(program);
  const u = (name: string) => gl.getUniformLocation(program, name);

  gl.uniform1i(u("uNoise"), 0);

  return {
    canvas,
    gl,
    program,
    u,
    resizeFlow(cols, rows) {
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    },
    uploadFlow(bytes, cols, rows) {
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    },
    resize(width, height, quality) {
      const displayScale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(width * displayScale));
      canvas.height = Math.max(1, Math.round(height * displayScale));
      fieldW = Math.max(1, Math.round(width * quality));
      fieldH = Math.max(1, Math.round(height * quality));
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, cloudTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fieldW, fieldH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.useProgram(program);
      gl.uniform2f(u("uRes"), fieldW, fieldH);
    },
    draw(cssHeight, dark, time) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, cloudBuffer);
      gl.viewport(0, 0, fieldW, fieldH);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE2);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(grating);
      gl.uniform2f(display, canvas.width, canvas.height);
      gl.uniform1f(height, cssHeight);
      gl.uniform1f(theme, dark);
      gl.uniform1f(waveTime, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      gl.deleteTexture(noiseTex);
      gl.deleteTexture(flowTex);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.deleteFramebuffer(cloudBuffer);
      gl.deleteTexture(cloudTex);
      gl.deleteProgram(grating);
      window.setTimeout(() => {
        if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
      }, 0);
    },
  };
}

/* Broad, viscous wake grid so pointer sweeps produce smooth swells, not choppy ripples. */
const FLOW_CELL = 18; // css px per cell
const FLOW_RADIUS = 195; // CSS px
const WAVE_SPEED = 56; // CSS px/s between neighbouring cells
const WIND_PX = 20; // gentle ambient drift to the left, CSS px/s
/** Smooth, unhurried wind progression. */
const gust = (t: number) => t + 1.1 * Math.sin(t * 0.11) + 0.45 * Math.sin(t * 0.23 + 1.3);

/* ------------------------------------------------------------------ */
/* Cloud sea                                                           */
/* ------------------------------------------------------------------ */

export function createCloudSea(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  options: CloudSeaOptions = {},
): CloudSea | null {
  const noise = noiseVolume(64, 12);
  const renderer = makeLayer(canvas, CLOUD_VOLUME, noise);

  if (!renderer) return null;
  const layer = renderer;

  /* -------- state -------- */

  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = motionPreference.matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const steps = coarse ? 28 : 42;
  let scale = coarse ? 0.48 : 0.6;
  const minScale = 0.3;

  let cssW = 1;
  let cssH = 1;
  let cols = 1;
  let rows = 1;
  let lift = new Float32Array(1);
  let velocity = new Float32Array(1);
  let scratch = new Float32Array(1);
  let bytes = new Uint8Array(4);

  let time = reduced ? 37 : 9 + Math.random() * 40;
  const theme = () => document.documentElement.dataset.theme === "light" ? 0 : 1;
  let dark = theme();
  let darkTarget = dark;

  let last: { x: number; y: number; time: number; id: number } | null = null;
  let flowActive = false;
  let visible = true;
  let hasArea = false;
  let raf = 0;
  let prev = 0;
  let timer = 0;
  const frameInterval = 1000 / (coarse ? 22 : 30);
  let animateUntil = performance.now() + 6000;
  let slow = 0;
  let destroyed = false;

  const horizonFrac = () => options.horizon ?? 0.065;

  const phase = () => {
    let t = time;

    try {
      const svg = options.gradient?.();

      if (svg && typeof svg.getCurrentTime === "function") t = svg.getCurrentTime();
    } catch {
      // Fall back to our own clock.
    }

    return (((t % CYCLE) + CYCLE) % CYCLE) / CYCLE;
  };

  const resize = () => {
    const r = root.getBoundingClientRect();
    hasArea = r.width > 0 && r.height > 0;
    if (!hasArea) {
      last = null;
      return;
    }

    cssW = Math.max(1, Math.round(r.width));
    cssH = Math.max(1, Math.round(r.height));
    layer.resize(cssW, cssH, scale);

    cols = Math.ceil(cssW / FLOW_CELL);
    rows = Math.ceil(cssH / FLOW_CELL);
    const n = cols * rows;

    lift = new Float32Array(n);
    velocity = new Float32Array(n);
    last = null;
    scratch = new Float32Array(n);
    bytes = new Uint8Array(n * 4).fill(128);
    layer.resizeFlow(cols, rows);
    layer.uploadFlow(bytes, cols, rows);
  };

  /* -------- the pointer's wake -------- */

  const pushAir = (x: number, y: number, ux: number, uy: number, impulse: number) => {
    const R = FLOW_RADIUS / FLOW_CELL;
    const cx = x / FLOW_CELL;
    const cy = y / FLOW_CELL;
    const i0 = Math.max(0, Math.floor(cx - R));
    const i1 = Math.min(cols - 1, Math.ceil(cx + R));
    const j0 = Math.max(0, Math.floor(cy - R));
    const j1 = Math.min(rows - 1, Math.ceil(cy + R));

    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const ox = (i + 0.5 - cx) / R;
        const oy = (j + 0.5 - cy) / R;
        const d2 = ox * ox + oy * oy;

        if (d2 >= 1) continue;
        const envelope = (1 - d2) ** 3;
        const along = ox * ux + oy * uy;
        velocity[j * cols + i] += impulse * envelope * (0.22 + 1.15 * along);
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (reduced || getActivity() !== "foreground" || !visible || !e.isPrimary) return;
    const r = root.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;

    if (x < 0 || y < 0 || x > r.width || y > r.height) {
      last = null;

      return;
    }
    const elapsed = last ? (e.timeStamp - last.time) / 1000 : 0;
    if (last && last.id === e.pointerId && elapsed > 0 && elapsed < 0.20) {
      const dx = x - last.x;
      const dy = y - last.y;
      const len = Math.hypot(dx, dy);

      if (len > 0) {
        const speed = len / elapsed;
        const gain = 0.52 * (1 - Math.exp(-speed / 520));
        const travel = Math.min(len, 1500 * elapsed);
        const n = Math.max(1, Math.ceil(travel / 32));
        for (let s = 0; s < n; s++) {
          const t = (s + 0.5) / n;
          pushAir(last.x + dx * t, last.y + dy * t, dx / len, dy / len, gain * travel / n);
        }
        flowActive = true;
      }
    }
    last = { x, y, time: e.timeStamp, id: e.pointerId };
    animateUntil = performance.now() + 1800;
    wake();
  };

  const onPointerLeave = () => {
    last = null;
  };

  /* -------- frame -------- */

  const advectLeft = (field: Float32Array, dt: number) => {
    const shift = WIND_PX * dt / FLOW_CELL;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const upstream = i + 1 < cols ? field[k + 1] : 0;
        scratch[k] = field[k] + shift * (upstream - field[k]);
      }
    }
    field.set(scratch);
  };

  const updateFlow = (dt: number) => {
    const substeps = Math.max(1, Math.ceil(dt * 60));
    const h = dt / substeps;
    const coupling = (WAVE_SPEED / FLOW_CELL) ** 2;
    for (let step = 0; step < substeps; step++) {
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const z = lift[k];
          const curvature = (i ? lift[k - 1] : z) + (i + 1 < cols ? lift[k + 1] : z)
            + (j ? lift[k - cols] : z) + (j + 1 < rows ? lift[k + cols] : z) - 4 * z;
          velocity[k] += (coupling * curvature - 3.1 * velocity[k] - 1.15 * z) * h;
        }
      }
      for (let k = 0; k < lift.length; k++) lift[k] += velocity[k] * h;
    }
    advectLeft(lift, dt);
    advectLeft(velocity, dt);
    let peak = 0;
    for (let k = 0; k < lift.length; k++) {
      bytes[k * 4] = Math.round(128 + 127 * Math.tanh(lift[k] / 36));
      peak = Math.max(peak, Math.abs(lift[k]), Math.abs(velocity[k]));
    }
    if (peak < 0.08) {
      lift.fill(0);
      velocity.fill(0);
      bytes.fill(128);
    }
    layer.uploadFlow(bytes, cols, rows);
    return peak >= 0.08;
  };

  const tints = () => {
    const p = phase();

    return [ALONG.left, ALONG.mid, ALONG.right].map((g) => gradientAt(g, p));
  };

  const render = () => {
    const [l, m, r] = tints();
    const g = gust(time);

    const { gl, u } = layer;

    gl.useProgram(layer.program);
    gl.uniform1f(u("uTime"), time);
    gl.uniform3f(u("uDrift"), 0.052 * g, 0, 0.16 * Math.sin(time * 0.055));
    gl.uniform1f(u("uHorizon"), horizonFrac());
    gl.uniform1f(u("uDark"), dark);
    gl.uniform1i(u("uSteps"), steps);
    gl.uniform3f(u("uTintL"), l[0], l[1], l[2]);
    gl.uniform3f(u("uTintM"), m[0], m[1], m[2]);
    gl.uniform3f(u("uTintR"), r[0], r[1], r[2]);
    layer.draw(cssH, dark, time);
  };

  function stop() {
    window.clearTimeout(timer);
    cancelAnimationFrame(raf);
    timer = raf = prev = 0;
  }

  function scheduleFrame() {
    const wait = prev ? Math.max(0, frameInterval - (performance.now() - prev)) : 0;
    timer = window.setTimeout(() => {
      timer = 0;
      raf = requestAnimationFrame(tick);
    }, wait);
  }

  function tick(now: number) {
    raf = 0;
    if (destroyed || !visible || !hasArea || getActivity() !== "foreground" || now >= animateUntil) {
      prev = 0;
      return;
    }
    const dt = Math.min(0.1, prev ? (now - prev) / 1000 : 0.016);
    prev = now;
    time += dt;
    dark += (darkTarget - dark) * (1 - Math.exp(-dt / 0.25));
    if (Math.abs(darkTarget - dark) < 0.002) dark = darkTarget;
    if (flowActive) flowActive = updateFlow(dt);

    if (dt > frameInterval * 0.0017) slow += 1;
    else if (slow > 0) slow -= 0.25;
    if (slow > 24 && scale > minScale) {
      scale = Math.max(minScale, scale * 0.82);
      slow = 0;
      layer.resize(cssW, cssH, scale);
    }
    render();
    scheduleFrame();
  }

  function wake() {
    if (!visible || !hasArea || destroyed || getActivity() === "hidden") return;
    if (reduced || getActivity() !== "foreground" || performance.now() >= animateUntil) {
      stop();
      dark = darkTarget;
      render();
    } else if (!timer && !raf) {
      scheduleFrame();
    }
  }

  /* -------- wiring -------- */

  resize();

  const ro = new ResizeObserver(() => {
    resize();
    if (hasArea) wake();
    else stop();
  });

  ro.observe(root);

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
    else stop();
  });

  io.observe(root);

  const mo = new MutationObserver(() => {
    darkTarget = theme();
    if (reduced) {
      dark = darkTarget;
    }
    wake();
  });

  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const onMotionPreference = () => {
    reduced = motionPreference.matches;
    if (reduced) {
      stop();
      last = null;
      dark = darkTarget;
    }
    wake();
  };

  const unsubscribe = subscribeActivity(() => {
    stop();
    last = null;
    if (getActivity() === "foreground") animateUntil = performance.now() + 1800;
    wake();
  });

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onPointerLeave);
  motionPreference.addEventListener("change", onMotionPreference);

  wake();

  return {
    destroy() {
      destroyed = true;
      stop();
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      unsubscribe();
      motionPreference.removeEventListener("change", onMotionPreference);
      layer.destroy();
    },
  };
}
