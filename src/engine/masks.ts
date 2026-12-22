import { MASK, maskControls, maskValue, type MaskKey } from '../fx/params';
import { allNodes } from '../state/graph';
import type { Doc, HudParams, PipeNode, ShaderState } from '../state/types';
import { makeTexture, type GL, type Program } from './gl';
import { modValue } from './mods';
import type { FrameInput } from './renderer';
import type { DetectParams } from './tracker';
import { SUBJECT_SIZE, useSubject } from './subject';

const usesHud = (n: PipeNode) => n.enabled && (n.type === 'hud' || n.shader?.p.fxMask === MASK.track);
const isSpecimen = (n: PipeNode) => n.enabled && n.shader?.kind === 'specimen';
export const needsTracking = (n: PipeNode) => usesHud(n) || isSpecimen(n);

/** 자동 레벨 구간. 셰이더의 u_autoLo·u_autoHi 와 같은 값이어야 검출 박스가 등온선과 맞는다 */
type Range = { loLuma?: number; hiLuma?: number } | null | undefined;
const specimenHud = new WeakMap<HudParams, DetectParams>();
/**
 * 트래커에 넘길 검출 설정. TrackingHUD 나 트래킹 마스크가 켜져 있으면 그 설정(doc.hud)의 트랙을 함께 쓴다.
 * Specimen HUD 만 있으면 이 노드의 Threshold 보다 뜨거운 영역을 추적한다. 값이 같으면 같은 객체를 돌려줘 재검출을 막는다.
 */
export function trackingParams(doc: Doc, range: Range): DetectParams {
  const p = allNodes(doc).find(isSpecimen)?.shader?.p;
  if (!p || doc.pipeline.some(usesHud) || doc.branches.some((b) => b.pipeline.some(usesHud))) return doc.hud;
  const invert = p.invert > 0.5;
  const lo = range?.loLuma ?? 0;
  const cut = p.threshold ?? 0.55;
  const threshold = lo + (invert ? 1 - cut : cut) * Math.max((range?.hiLuma ?? 1) - lo, 0.25);
  let hud = specimenHud.get(doc.hud);
  if (hud?.threshold !== threshold || hud.invert !== invert) {
    hud = { ...doc.hud, mode: 'brightness', threshold, invert, minArea: Math.max(0.5, doc.hud.minArea), fill: true };
    specimenHud.set(doc.hud, hud);
  }
  return hud;
}

// 기본 패스는 손대지 않는다. 마스크가 있을 때만 같은 드로 호출 안에서 입력과 출력(히스토리 알파 포함)을 합성한다.
export function withMask(source: string): string {
  return source.replace('void main()', 'void applyEffect()') + `
uniform int u_fxMask;
uniform float u_fxFeather, u_fxInvert, u_fxMin, u_fxMax;
uniform float u_fxColor, u_fxHue, u_fxRange, u_fxChroma, u_fxEdge;
uniform float u_fxTrack, u_fxShape, u_fxX, u_fxY, u_fxW, u_fxH;
uniform int u_boxCount;
uniform vec4 u_boxes[24];
uniform sampler2D u_fxMatte;

float maskCoverage(vec3 rgb) {
  float fe = max(0.0001, u_fxFeather);
  vec2 pt = vec2(v_uv.x, 1.0 - v_uv.y);
  if (u_fxMask == ${MASK.luma}) {
    float y = luma(rgb);
    float lo = min(u_fxMin, u_fxMax), hi = max(u_fxMin, u_fxMax);
    return smoothstep(lo-fe, lo, y) * (1.0 - smoothstep(hi, hi+fe, y));
  }
  if (u_fxMask == ${MASK.color}) {
    if (u_fxColor > 0.5) {
      vec2 d = max(u_px, 1.0) / u_res;
      vec3 dx = texture(u_tex, v_uv+vec2(d.x,0)).rgb - texture(u_tex, v_uv-vec2(d.x,0)).rgb;
      vec3 dy = texture(u_tex, v_uv+vec2(0,d.y)).rgb - texture(u_tex, v_uv-vec2(0,d.y)).rgb;
      float edge = length(vec2(luma(dx), luma(dy)));
      return smoothstep(u_fxEdge - fe * 0.5, u_fxEdge + fe * 0.5, edge);
    }
    float chroma = max(max(rgb.r,rgb.g),rgb.b) - min(min(rgb.r,rgb.g),rgb.b);
    float hue = atan(1.73205 * (rgb.g-rgb.b), 2.0*rgb.r-rgb.g-rgb.b + 1e-6) / TAU;
    float dist = abs(fract(hue - u_fxHue / 360.0 + 0.5) - 0.5);
    return (1.0 - smoothstep(u_fxRange/360.0, u_fxRange/360.0 + fe*0.25, dist))
      * smoothstep(u_fxChroma-fe, u_fxChroma, chroma);
  }
  if (u_fxMask == ${MASK.track}) {
    float inside = 0.0;
    for (int i=0; i<24; ++i) {
      if (i >= u_boxCount) break;
      vec4 box = u_boxes[i];
      vec2 d = abs(pt - box.xy) - box.zw;
      inside = max(inside, 1.0 - smoothstep(-fe*0.1, fe*0.1, max(d.x,d.y)));
    }
    if (u_fxTrack > 1.5) return inside * u_motionSig;
    return u_fxTrack > 0.5 ? 1.0 - inside : inside;
  }
  if (u_fxMask == ${MASK.shape} && u_fxShape < 1.5) {
    vec2 q = abs(pt - vec2(u_fxX, u_fxY)) * 2.0 / max(vec2(u_fxW,u_fxH), vec2(0.001));
    float dist = u_fxShape < 0.5 ? length(q) : max(q.x,q.y);
    return 1.0 - smoothstep(1.0-fe, 1.0+fe, dist);
  }
  // AI와 브러시는 정적인 밉맵에서 페더 폭에 맞는 레벨만 읽는다.
  float lod = log2(1.0 + 0.06 * float(textureSize(u_fxMatte, 0).y) * u_fxFeather);
  return textureLod(u_fxMatte, v_uv, lod).r;
}
void main() {
  applyEffect();
  vec4 inputPixel = texture(u_tex, v_uv);
  float coverage = maskCoverage(inputPixel.rgb);
  o = mix(inputPixel, o, u_fxInvert > 0.5 ? 1.0 - coverage : coverage);
}`;
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: number[][], width: number) {
  const { width: w, height: h } = ctx.canvas;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1, width * h);
  for (const s of strokes) {
    if (s.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(s[0] * w, s[1] * h);
    if (s.length === 2) ctx.lineTo(s[0] * w + 0.01, s[1] * h);
    for (let i = 2; i < s.length; i += 2) ctx.lineTo(s[i] * w, s[i+1] * h);
    ctx.stroke();
  }
}

type Matte = { tex: WebGLTexture; source?: unknown; width?: number; aspect?: number };
export class Masks {
  private mattes = new Map<string, Matte>();
  private boxes = new Float32Array(24 * 4);
  private active = new Set<string>();
  constructor(private gl: GL) {}

  bind(p: Program, st: ShaderState, id: string, frame: FrameInput, aspect: number) {
    const gl = this.gl;
    const mode = st.p.fxMask;
    const value = (key: MaskKey) => maskValue(st.p, key);
    gl.uniform1i(p.u('u_fxMask'), mode);
    for (const d of maskControls(st.p)) {
      const base = st.p[d.key] ?? d.def;
      const v = d.options || d.toggle ? base : modValue(frame.doc.mods, id, d.key, base, d.min, d.max, frame.signals);
      gl.uniform1f(p.u('u_' + d.key), v);
    }
    if (mode === MASK.track) {
      const count = Math.min(frame.tracks.length, 24);
      gl.uniform1i(p.u('u_boxCount'), count);
      for (let i = 0; i < count; i++) {
        const t = frame.tracks[i];
        this.boxes[i*4] = t.x + t.w/2;
        this.boxes[i*4+1] = t.y + t.h/2;
        this.boxes[i*4+2] = t.w/2;
        this.boxes[i*4+3] = t.h/2;
      }
      if (count) gl.uniform4fv(p.u('u_boxes[0]'), this.boxes, 0, count * 4);
    }
    const subject = mode === MASK.subject;
    if (!subject && !(mode === MASK.shape && value('fxShape') === 2)) {
      gl.uniform1i(p.u('u_fxMatte'), 0);
      return;
    }
    const key = subject ? 'subject' : 'brush:' + id;
    this.active.add(key);
    gl.uniform1i(p.u('u_fxMatte'), 6);
    gl.activeTexture(gl.TEXTURE6);
    let m = this.mattes.get(key);
    if (!m) {
      m = { tex: makeTexture(gl) };
      this.mattes.set(key, m);
    }
    gl.bindTexture(gl.TEXTURE_2D, m.tex);
    if (subject) {
      const mask = useSubject.getState().mask!;
      if (m.source === mask) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, SUBJECT_SIZE, SUBJECT_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
      m.source = mask;
    } else {
      const width = value('fxBrush');
      if (m.source === st.brush && m.width === width && m.aspect === aspect) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(1536 * Math.min(1, aspect)));
      canvas.height = Math.max(1, Math.round(1536 / Math.max(1, aspect)));
      const ctx = canvas.getContext('2d')!;
      ctx.strokeStyle = '#fff';
      drawStrokes(ctx, st.brush ?? [], width);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      Object.assign(m, { source: st.brush, width, aspect });
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  finish() {
    for (const [key, m] of this.mattes) {
      if (this.active.has(key)) continue;
      this.gl.deleteTexture(m.tex);
      this.mattes.delete(key);
    }
    this.active.clear();
  }
}
