// WebGL2 렌더러. React 와 무관하며, 프리뷰·썸네일·내보내기가 각각 인스턴스를 하나씩 쓴다.
// 파이프라인: 소스 → [stretch | shader | typo | hud …(순서 자유)] → 프레젠트(Before/After 분할)
import { SHADER_DEFS, type ShaderDef } from '../state/shaderDefs';
import { hasGenerator, isGenerator } from '../state/graph';
import { tr } from '../state/i18n';
import { useStore } from '../state/store';
import { BLEND_MODES, type Branch, type Doc, type PipeNode, type ShaderKind, type ShaderState } from '../state/types';
import { compile, freeTarget, hexToRgb, makeTarget, makeTexture, type GL, type Program, type Target } from './gl';
import type { Balance } from './balance';
import { GeneratorTextures } from './generators';
import { Masks, needsTracking, withMask } from './masks';
import { MASK } from '../fx/params';
import { useSubject } from './subject';
import { mediaAt } from '../state/media';
import { LayerTextures } from './layers';
import { drawHud } from './hud';
import { hasMods, modValue, type Signals } from './mods';
import { packCells, type Cell } from './quadtree';
import * as S from './shaders';
import { Tracker, type Track } from './tracker';
import { drawTypo, layoutTypo, type TypoLayout } from './typo';

// Auto-balance restores detail from the base image. A replacement source must not inherit that image.
function replacesBase(n: PipeNode, time: number) {
  const s = n.shader;
  if (n.enabled && s?.kind === 'ascii' && !s.p.fxMask && s.mix === 1 && (s.p.charset === 5 || s.p.threshold > 0 || s.p.padding > 0)) return true;
  if (n.enabled && s && isGenerator(n)) return !s.p.blend && !s.p.fxMask && s.mix === 1;
  return n.enabled && s?.kind === 'overlay' && !s.p.mode && !s.p.fxMask && s.mix === 1 &&
    (s.p.opacity ?? 1) === 1 && !!mediaAt(s, time);
}

function balanceOutput(f: FrameInput) {
  return f.doc.autoBalance && !f.doc.pipeline.some(n => replacesBase(n, f.time)) &&
    !f.doc.branches.some(b => b.blend?.mode === 'normal' && b.blend.opacity === 1 && b.pipeline.some(n => replacesBase(n, f.time)));
}

export interface FrameInput {
  doc: Doc;
  time: number;
  loop: number;
  bass: number;
  treble: number;
  /** 셰이더 글로우 가산값 0..1 */
  reactGlow: number;
  /** 스트레치 강도 배율 0..1 */
  reactStretch: number;
  /** HUD 펄스 0..1 */
  reactHud: number;
  cells: Cell[];
  cellsVersion: number;
  tracks: Track[];
  /** Before/After 분할 (-1 = 끔) */
  split: number;
  /** 전체 효과 바이패스 — 파이프라인을 건너뛰고 원본만 그린다 */
  bypass?: boolean;
  liveStroke: number[] | null;
  /** 실시간 데이터 패칭 신호(Audio·TrackingHUD) — doc.mods 와이어가 파라미터에 적용한다 */
  signals: Signals;
}

/** Flow 미니 프리뷰 패스의 체인 하나 (renderTaps 입력) */
export interface TapChain {
  blend?: Branch['blend'];
  /** 실행할 노드 — 호출자가 필요한 곳까지 잘라서 넘긴다 */
  pipeline: PipeNode[];
  /** 체인 최종 결과 키('output' | 'out:<branchId>'). 필요 없으면 null */
  out: string | null;
}

/** 아틀라스(렌더러 캔버스) 안의 타일 위치 — 2D 캔버스 좌표(좌상단 원점) */
export interface TapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SourceAnalysis {
  bgLuma?: number;
  fgLuma?: number;
  loLuma?: number;
  hiLuma?: number;
  balance?: Balance;
}

type SourceOptions = SourceAnalysis & { video: boolean; hasAlpha: boolean };

interface Fx {
  main?: Program;
  masked?: Program;
  pre?: Program;
}

interface History {
  a: Target;
  b: Target;
  flip: boolean;
  time?: number;
  kind: ShaderKind;
}

export class Renderer {
  readonly gl: GL;
  readonly maxTex: number;
  w = 0;
  h = 0;
  hasSource = false;
  lost = false;
  typoLayout: TypoLayout | null = null;
  /** 컨텍스트 손실/복구/복구 실패를 UI 에 알린다 */
  onEvent: ((kind: 'lost' | 'restored' | 'failed') => void) | null = null;
  /** 복구가 실패해 이 렌더러를 더는 쓸 수 없다 */
  failed = false;
  private disposed = false;
  private restoreTimer = 0;
  private saved: { src: TexImageSource; sw: number; sh: number; opts: SourceOptions } | null = null;

  private vao!: WebGLVertexArrayObject;
  private cellVao!: WebGLVertexArrayObject;
  private cellBuf!: WebGLBuffer;
  private cellCount = 0;
  private cellsVersion = -1;

  private pBranch?: Program;
  private composite: Target | null = null;
  private pCopy!: Program;
  private pPrep!: Program;
  private pPresent!: Program;
  private pBlur!: Program;
  private pOverlay!: Program;
  private pCells!: Program;
  private masks!: Masks;
  private layers!: LayerTextures;
  private generators!: GeneratorTextures;
  // Retain a procedural source across downstream ping-pong passes (e.g. Blend → Original).
  private generated: Target | null = null;
  private generatedChain = false;
  private trackInput = false;
  private tracking: Target | null = null;
  private detectors = new Map<string, { tracker: Tracker; time: number; doc: Doc; used: boolean }>();
  private trackPixels = new Uint8Array(160 * 160 * 4);
  private trackGray = new Uint8Array(160 * 160);
  private fx = new Map<ShaderKind, Fx>();

  private srcTex!: WebGLTexture;
  private black!: WebGLTexture;
  private hasAlpha = false;
  /** 지금 실행 중인 노드 id(와이어 적용 대상) */
  private curNode: string | null = null;
  private autoKey = 0.42;
  private autoDark = false;
  /** 소스 루마의 자동 레벨 구간(2~98%) — ASCII Auto Levels 가 쓴다 */
  private autoLo = 0;
  private autoHi = 1;
  private balance?: Balance;

  private base: Target | null = null;
  private pp: Target[] = [];
  private half: Target[] = [];
  private quarter: Target[] = [];
  private history = new Map<string, History>();

  private typoCanvas = document.createElement('canvas');
  private typoCtx = this.typoCanvas.getContext('2d')!;
  private typoTex!: WebGLTexture;
  private typoKey: [number, unknown, number, number] = [-1, null, 0, 0];

  private hudCanvas = document.createElement('canvas');
  private hudCtx = this.hudCanvas.getContext('2d')!;
  private hudTex!: WebGLTexture;
  private hudEmpty = true;

  private penCanvas = document.createElement('canvas');
  private penCtx = this.penCanvas.getContext('2d')!;
  private penTex!: WebGLTexture;
  private penKey: [unknown, number, unknown, number, number] = [null, 0, null, 0, 0];

  constructor(
    readonly canvas: HTMLCanvasElement,
    opts?: { preserve?: boolean },
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: !!opts?.preserve,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error(tr('WebGL2 를 사용할 수 없는 브라우저입니다', useStore.getState().lang));
    this.gl = gl;
    this.maxTex = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    this.initGL();
    // GPU 컨텍스트가 날아가면(대형 내보내기·GPU 메모리 압박) 화면이 빈 캔버스로 남는다.
    // 기본 동작(복구 거부)을 막고, 복구되면 리소스를 다시 만든다.
    canvas.addEventListener('webglcontextlost', (e) => {
      if (this.disposed) return;
      e.preventDefault();
      this.lost = true;
      this.onEvent?.('lost');
      // 브라우저가 복구 이벤트를 끝내 보내지 않는 경우(GPU 블록리스트 등)를 알린다 — 재시도 루프는 돌지 않는다
      window.clearTimeout(this.restoreTimer);
      this.restoreTimer = window.setTimeout(() => {
        if (this.lost && !this.disposed) this.fail();
      }, 12000);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.disposed) return;
      window.clearTimeout(this.restoreTimer);
      try {
        this.rebuild();
      } catch (e) {
        console.error('[FRACT] WebGL restore failed:', e);
        this.fail();
        return;
      }
      this.lost = false;
      this.failed = false;
      this.onEvent?.('restored');
    });
  }

  /** 복구 실패: lost 를 유지해 프레임 루프가 렌더를 건너뛰게 하고(매 프레임 예외 방지) UI 에 한 번만 알린다 */
  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.lost = true;
    this.onEvent?.('failed');
  }

  /** 컨텍스트를 쓸 수 없는 상태인가 (이벤트 도착 전의 손실도 isContextLost 로 잡는다) */
  contextLost(): boolean {
    return this.lost || this.gl.isContextLost();
  }

  /** 모든 GL 리소스 생성 (생성자·컨텍스트 복구 공용) */
  private initGL(): void {
    const gl = this.gl;
    this.fx.clear();
    this.pBranch = undefined;
    this.composite = null;
    this.masks = new Masks(gl);
    this.layers = new LayerTextures(gl);
    this.generators = new GeneratorTextures(gl);
    this.generated = this.tracking = null;
    this.detectors.clear();
    this.history.clear();
    this.base = null;
    this.pp = [];
    this.half = [];
    this.quarter = [];
    this.cellsVersion = -1;
    this.typoKey = [-1, null, 0, 0];
    this.penKey = [null, 0, null, 0, 0];
    this.hudEmpty = true;

    this.vao = gl.createVertexArray()!;
    this.pCopy = compile(gl, S.VS_FULL, S.FS_COPY, 'copy');
    this.pPrep = compile(gl, S.VS_FULL, S.FS_PREP, 'prep');
    this.pPresent = compile(gl, S.VS_FULL, S.FS_PRESENT, 'present');
    this.pBlur = compile(gl, S.VS_FULL, S.FS_BLUR, 'blur');
    this.pOverlay = compile(gl, S.VS_FULL, S.FS_OVERLAY, 'overlay');
    this.pCells = compile(gl, S.VS_CELLS, S.FS_CELLS, 'cells');

    this.cellVao = gl.createVertexArray()!;
    this.cellBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.cellVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cellBuf);
    const stride = 40;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 32);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.srcTex = makeTexture(gl);
    this.typoTex = makeTexture(gl);
    this.hudTex = makeTexture(gl);
    this.penTex = makeTexture(gl);
    this.black = makeTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    for (const t of [this.typoTex, this.hudTex, this.penTex]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
  }

  /** 컨텍스트 복구: 리소스를 새로 만들고 마지막 소스를 다시 올린다 */
  private rebuild(): void {
    this.initGL();
    const w = this.w;
    const h = this.h;
    this.w = 0;
    this.h = 0;
    if (w > 1 && h > 1) this.resize(w, h);
    if (this.saved) {
      this.setSource(this.saved.src, this.saved.sw, this.saved.sh, this.saved.opts);
      this.hasSource = true;
      this.clearHistory();
    }
  }

  // ── 소스 ────────────────────────────────────────────────────────────
  setSource(
    src: TexImageSource,
    sw: number,
    sh: number,
    opts: SourceOptions,
  ): void {
    const gl = this.gl;
    let upload: TexImageSource = src;
    // ImageBitmap 은 UNPACK_FLIP_Y_WEBGL 이 무시된다(WebGL 사양) → 2D 캔버스를 거쳐 올려야 다른 소스와 같은 방향이 된다.
    // 같은 경로에서 GPU 최대 텍스처 크기를 넘는 이미지를 축소한다.
    const tooBig = Math.max(sw, sh) > this.maxTex;
    if (!opts.video && (tooBig || (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap))) {
      const k = tooBig ? this.maxTex / Math.max(sw, sh) : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * k));
      c.height = Math.max(1, Math.round(sh * k));
      c.getContext('2d')!.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height);
      upload = c;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, upload);
    if (opts.video) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    } else {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    this.hasAlpha = opts.hasAlpha;
    this.saved = { src, sw, sh, opts };
    this.setAnalysis(opts);
    this.hasSource = true;
    this.clearHistory();
  }

  setAnalysis(opts: SourceAnalysis): void {
    if (opts.bgLuma !== undefined && opts.fgLuma !== undefined) {
      this.autoKey = Math.max(0.08, Math.min(0.92, (opts.bgLuma + opts.fgLuma) / 2));
      this.autoDark = opts.fgLuma < opts.bgLuma;
    }
    this.autoLo = opts.loLuma ?? 0;
    this.autoHi = opts.hiLuma ?? 1;
    this.balance = opts.balance;
  }

  updateVideo(video: HTMLVideoElement): void {
    if (video.readyState < 2) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  /** 소스 텍스처 내용만 교체 (크기·필터·히스토리 유지) — 미니 프리뷰의 축소 비디오 프레임용 */
  updateFrame(src: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }

  clearSource(): void {
    this.hasSource = false;
    this.saved = null;
  }

  resize(w: number, h: number): void {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h) return;
    const gl = this.gl;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    freeTarget(gl, this.base);
    freeTarget(gl, this.generated);
    freeTarget(gl, this.tracking);
    this.generated = this.tracking = null;
    freeTarget(gl, this.composite);
    this.composite = null;
    for (const t of [...this.pp, ...this.half, ...this.quarter]) freeTarget(gl, t);
    this.base = makeTarget(gl, w, h);
    this.pp = [makeTarget(gl, w, h), makeTarget(gl, w, h)];
    const hw = Math.max(1, Math.ceil(w / 2));
    const hh = Math.max(1, Math.ceil(h / 2));
    this.half = [makeTarget(gl, hw, hh), makeTarget(gl, hw, hh), makeTarget(gl, hw, hh)];
    const qw = Math.max(1, Math.ceil(w / 4));
    const qh = Math.max(1, Math.ceil(h / 4));
    this.quarter = [makeTarget(gl, qw, qh), makeTarget(gl, qw, qh)];
    this.clearHistory();
    for (const c of [this.typoCanvas, this.hudCanvas]) {
      c.width = w;
      c.height = h;
    }
    this.penCanvas.width = hw;
    this.penCanvas.height = hh;
    this.typoKey = [-1, null, 0, 0];
    this.penKey = [null, 0, null, 0, 0];
    this.hudEmpty = true;
  }

  /** 폰트 로드 등으로 2D 오버레이를 다시 그려야 할 때 */
  invalidateOverlays(): void {
    this.generators.invalidateFonts();
    this.typoKey = [-1, null, 0, 0];
  }

  clearHistory(): void {
    this.detectors.clear();
    for (const h of this.history.values()) {
      freeTarget(this.gl, h.a);
      freeTarget(this.gl, h.b);
    }
    this.history.clear();
  }

  // ── 저수준 헬퍼 ──────────────────────────────────────────────────────
  private begin(p: Program, target: Target | null): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.w, target ? target.h : this.h);
    gl.useProgram(p.prog);
  }

  private tex(unit: number, t: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
  }

  private draw(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  private dst(cur: WebGLTexture): Target {
    return cur === this.pp[0].tex ? this.pp[1] : this.pp[0];
  }

  private getFx(kind: ShaderKind): Fx {
    let f = this.fx.get(kind);
    if (!f) {
      const src = S.FX_SOURCES[kind];
      f = {
        pre: src.pre ? compile(this.gl, S.VS_FULL, src.pre, `fx.${kind}.pre`) : undefined,
      };
      this.fx.set(kind, f);
    }
    return f;
  }

  private blur(from: WebGLTexture, a: Target, b: Target, radius: number): void {
    // from → a(H) → b(V) → a(H×2) → b(V×2)
    const gl = this.gl;
    const sx = radius / a.w;
    const sy = radius / a.h;
    this.begin(this.pBlur, a);
    gl.uniform1i(this.pBlur.u('u_tex'), 0);
    this.tex(0, from);
    gl.uniform2f(this.pBlur.u('u_step'), sx, 0);
    this.draw();
    this.begin(this.pBlur, b);
    this.tex(0, a.tex);
    gl.uniform2f(this.pBlur.u('u_step'), 0, sy);
    this.draw();
    this.begin(this.pBlur, a);
    this.tex(0, b.tex);
    gl.uniform2f(this.pBlur.u('u_step'), sx * 2.2, 0);
    this.draw();
    this.begin(this.pBlur, b);
    this.tex(0, a.tex);
    gl.uniform2f(this.pBlur.u('u_step'), 0, sy * 2.2);
    this.draw();
  }

  private uploadCanvas(tex: WebGLTexture, c: HTMLCanvasElement, premultiply: boolean): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  // ── 레이어 ──────────────────────────────────────────────────────────
  private runStretch(cur: WebGLTexture, f: FrameInput): WebGLTexture {
    const gl = this.gl;
    if (f.cellsVersion !== this.cellsVersion) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cellBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packCells(f.cells), gl.DYNAMIC_DRAW);
      this.cellCount = f.cells.length;
      this.cellsVersion = f.cellsVersion;
    }
    const d = this.dst(cur);
    this.begin(this.pCopy, d);
    gl.uniform1i(this.pCopy.u('u_tex'), 0);
    this.tex(0, cur);
    this.draw();
    if (this.cellCount) {
      const p = this.pCells;
      gl.useProgram(p.prog);
      gl.bindVertexArray(this.cellVao);
      gl.uniform1i(p.u('u_tex'), 0);
      const sid = this.curNode;
      const mods = f.doc.mods;
      const strength = sid ? modValue(mods, sid, 'strength', f.doc.stretch.strength, 0, 100, f.signals) : f.doc.stretch.strength;
      const motion = sid ? modValue(mods, sid, 'motion', f.doc.stretch.motion, 0, 1, f.signals) : f.doc.stretch.motion;
      gl.uniform1f(p.u('u_strength'), (strength / 100) * f.reactStretch);
      gl.uniform1f(p.u('u_motion'), motion);
      gl.uniform1f(p.u('u_loop'), f.loop);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.cellCount);
      gl.bindVertexArray(this.vao);
    }
    return d.tex;
  }

  private overlay(cur: WebGLTexture, ov: WebGLTexture, glowTex: WebGLTexture, glow: number): WebGLTexture {
    const gl = this.gl;
    const d = this.dst(cur);
    const p = this.pOverlay;
    this.begin(p, d);
    gl.uniform1i(p.u('u_tex'), 0);
    gl.uniform1i(p.u('u_ov'), 1);
    gl.uniform1i(p.u('u_glowTex'), 2);
    gl.uniform1f(p.u('u_glow'), glow);
    this.tex(0, cur);
    this.tex(1, ov);
    this.tex(2, glowTex);
    this.draw();
    return d.tex;
  }

  private runTypo(cur: WebGLTexture, f: FrameInput): WebGLTexture {
    const k = this.typoKey;
    if (k[0] !== f.cellsVersion || k[1] !== f.doc.typo || k[2] !== this.w || k[3] !== this.h) {
      this.typoLayout = layoutTypo(f.cells, f.doc.typo, this.w, this.h);
      drawTypo(this.typoCtx, this.typoLayout);
      this.uploadCanvas(this.typoTex, this.typoCanvas, true);
      this.typoKey = [f.cellsVersion, f.doc.typo, this.w, this.h];
    }
    return this.overlay(cur, this.typoTex, this.black, 0);
  }

  private runHud(cur: WebGLTexture, f: FrameInput): WebGLTexture {
    let hud = f.doc.hud;
    const hid = this.curNode;
    if (hid && hasMods(f.doc, hid)) {
      hud = {
        ...hud,
        glow: modValue(f.doc.mods, hid, 'glow', hud.glow, 0, 2, f.signals),
        lineWidth: modValue(f.doc.mods, hid, 'lineWidth', hud.lineWidth, 0.5, 6, f.signals),
        textScale: modValue(f.doc.mods, hid, 'textScale', hud.textScale, 0.5, 2.5, f.signals),
      };
    }
    if (!f.tracks.length) {
      if (!this.hudEmpty) {
        this.hudCtx.clearRect(0, 0, this.w, this.h);
        this.uploadCanvas(this.hudTex, this.hudCanvas, true);
        this.hudEmpty = true;
      }
      return cur;
    }
    drawHud(this.hudCtx, this.w, this.h, f.tracks, hud, f.reactHud, f.time);
    this.uploadCanvas(this.hudTex, this.hudCanvas, true);
    this.hudEmpty = false;
    let glowTex = this.black;
    if (hud.glow > 0.01) {
      this.blur(this.hudTex, this.quarter[0], this.quarter[1], 1.4 * (this.h / 1080) + 0.6);
      glowTex = this.quarter[1].tex;
    }
    return this.overlay(cur, this.hudTex, glowTex, hud.glow * 1.5 * (1 + f.reactHud * 1.5));
  }

  private updatePen(f: FrameInput): void {
    const pen = f.doc.pen;
    const k = this.penKey;
    const liveLen = f.liveStroke ? f.liveStroke.length : 0;
    if (k[0] === pen.strokes && k[1] === pen.width && k[2] === f.liveStroke && k[3] === liveLen && k[4] === this.w) return;
    const c = this.penCanvas;
    const ctx = this.penCtx;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, pen.width * (this.h / 1080) * 0.5);
    const all = f.liveStroke ? [...pen.strokes, f.liveStroke] : pen.strokes;
    for (const s of all) {
      if (s.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(s[0] * c.width, s[1] * c.height);
      if (s.length === 2) ctx.lineTo(s[0] * c.width + 0.01, s[1] * c.height);
      for (let i = 2; i < s.length; i += 2) ctx.lineTo(s[i] * c.width, s[i + 1] * c.height);
      ctx.stroke();
    }
    this.uploadCanvas(this.penTex, c, false);
    this.penKey = [pen.strokes, pen.width, f.liveStroke, liveLen, this.w];
  }

  private fxUniforms(p: Program, st: ShaderState, def: ShaderDef, f: FrameInput, nodeId: string): void {
    const modded = hasMods(f.doc, nodeId);
    const val = (key: string, base: number, min: number, max: number): number =>
      modded ? modValue(f.doc.mods, nodeId, key, base, min, max, f.signals) : base;
    const gl = this.gl;
    gl.uniform1i(p.u('u_tex'), 0);
    gl.uniform1i(p.u('u_src'), 1);
    gl.uniform1i(p.u('u_mask'), 2);
    gl.uniform1i(p.u('u_blur'), 3);
    gl.uniform1i(p.u('u_prev'), 4);
    gl.uniform1i(p.u('u_pen'), 5);
    gl.uniform2f(p.u('u_res'), this.w, this.h);
    gl.uniform1f(p.u('u_px'), this.h / 1080);
    gl.uniform1f(p.u('u_time'), f.time);
    gl.uniform1f(p.u('u_loop'), f.loop);
    gl.uniform1f(p.u('u_bass'), f.bass);
    gl.uniform1f(p.u('u_treble'), f.treble);
    gl.uniform1f(p.u('u_react'), f.reactGlow);
    gl.uniform1f(p.u('u_mix'), val('mix', st.mix, 0, 1));
    gl.uniform1f(p.u('u_level'), f.signals.level);
    gl.uniform1f(p.u('u_motionSig'), f.signals.motion);
    gl.uniform2f(p.u('u_trackXY'), f.signals.trackX, f.signals.trackY);
    gl.uniform1f(p.u('u_hasAlpha'), !this.generatedChain && this.hasAlpha ? 1 : 0);
    gl.uniform1f(p.u('u_autoKey'), this.generatedChain ? 0.5 : this.autoKey);
    gl.uniform1f(p.u('u_autoDark'), !this.generatedChain && this.autoDark ? 1 : 0);
    gl.uniform1f(p.u('u_autoLo'), this.generatedChain ? 0 : this.autoLo);
    gl.uniform1f(p.u('u_autoHi'), this.generatedChain ? 1 : this.autoHi);
    for (const d of def.params) gl.uniform1f(p.u(`u_${d.key}`), d.options ? (st.p[d.key] ?? d.def) : val(d.key, st.p[d.key] ?? d.def, d.min, d.max));
    for (const c of def.colors) {
      const rgb = hexToRgb(st.c[c.key] ?? c.def);
      gl.uniform3f(p.u(`u_${c.key}`), rgb[0], rgb[1], rgb[2]);
    }
  }

  private runShader(cur: WebGLTexture, node: PipeNode, f: FrameInput, seen: Set<string>): WebGLTexture {
    const st = node.shader;
    if (!st) return cur;
    const def = SHADER_DEFS[st.kind];
    const src = S.FX_SOURCES[st.kind];
    const masked = !!st.p.fxMask;
    if (st.p.fxMask === MASK.subject && (this.saved?.opts.video || !useSubject.getState().mask)) return cur;
    const mediaId = st.kind === 'overlay' && mediaAt(st, f.time);
    const media = mediaId ? this.layers.get(mediaId, st.sequence ? 'seq:' + node.id : mediaId) : null;
    if (st.kind === 'overlay' && !media) return cur;
    const fx = this.getFx(st.kind);
    const main = masked
      ? (fx.masked ??= compile(this.gl, S.VS_FULL, withMask(src.main), `fx.${st.kind}.masked`))
      : (fx.main ??= compile(this.gl, S.VS_FULL, src.main, `fx.${st.kind}`));
    let maskTex = this.black;
    let blurTex = this.black;

    if (st.kind === 'rim') this.updatePen(f);

    if (fx.pre) {
      this.begin(fx.pre, this.half[0]);
      this.fxUniforms(fx.pre, st, def, f, node.id);
      this.tex(0, cur);
      this.tex(1, this.generatedChain ? this.generated!.tex : this.srcTex);
      this.tex(5, this.penTex);
      this.draw();
      // 블러 반경도 와이어(모듈레이션)를 거친다 — 셰이더 uniform 과 같은 값이어야 코어 글로우·림·그림자가 같이 움직인다
      let rad = 4;
      if (src.blurKey) {
        const pd = def.params.find((d) => d.key === src.blurKey);
        rad = st.p[src.blurKey] ?? pd?.def ?? 4;
        if (pd && hasMods(f.doc, node.id)) rad = modValue(f.doc.mods, node.id, src.blurKey, rad, pd.min, pd.max, f.signals);
      }
      const radius = rad * (this.h / 1080) * 0.5 + 0.35;
      this.blur(this.half[0].tex, this.half[1], this.half[2], radius);
      maskTex = this.half[0].tex;
      blurTex = this.half[2].tex;
    }

    let target: Target;
    let prev = this.black;
    if (src.history) {
      let h = this.history.get(node.id);
      if (h && h.kind !== st.kind) {
        freeTarget(this.gl, h.a);
        freeTarget(this.gl, h.b);
        h = undefined;
      }
      if (!h) {
        h = { a: makeTarget(this.gl, this.w, this.h), b: makeTarget(this.gl, this.w, this.h), flip: false, kind: st.kind };
        this.history.set(node.id, h);
      }
      seen.add(node.id);
      // 일시정지 중 옵션을 조작해도 피드백 시간이 진행되지 않는다.
      if (st.kind !== 'feedback' || h.time !== f.time) {
        h.flip = !h.flip;
        h.time = f.time;
      }
      target = h.flip ? h.b : h.a;
      prev = h.flip ? h.a.tex : h.b.tex;
    } else {
      target = this.dst(cur);
    }

    let generated;
    if (st.kind === 'gen-type') {
      generated = this.generators.headline(node.id, st, this.w, this.h);
    } else if (st.kind === 'gen-particles') {
      const count = modValue(f.doc.mods, node.id, 'count', st.p.count ?? 24000, 10000, 40000, f.signals);
      generated = this.generators.particles(node.id, st, this.w, this.h, count,
        (program) => this.fxUniforms(program, st, def, f, node.id));
      this.gl.bindVertexArray(this.vao);
    }
    const replace = def.cat === 'generator' && replacesBase(node, f.time);
    if (replace) {
      this.generated ??= makeTarget(this.gl, this.w, this.h);
      if (cur !== this.generated.tex) target = this.generated;
      this.generatedChain = false;
    }
    this.begin(main, target);
    if (generated) {
      this.gl.uniform1i(main.u('u_generated'), 7);
      this.gl.uniform1f(main.u('u_lines'), generated.lines);
      this.tex(7, generated.tex);
    }
    this.fxUniforms(main, st, def, f, node.id);
    if (masked) this.masks.bind(main, st, node.id, f, this.w / this.h);
    if (media) {
      this.gl.uniform1i(main.u('u_media'), 7);
      this.gl.uniform1f(main.u('u_mediaAspect'), media.aspect);
      this.tex(7, media.tex);
    }
    this.tex(0, cur);
    this.tex(1, this.generatedChain ? this.generated!.tex : this.srcTex);
    this.tex(2, maskTex);
    this.tex(3, blurTex);
    this.tex(4, prev);
    this.tex(5, this.penTex);
    this.draw();
    if (replace) {
      this.generatedChain = true;
      // Two adjacent generators must not sample from the active draw framebuffer.
      if (target !== this.generated) {
        this.begin(this.pCopy, this.generated);
        this.gl.uniform1i(this.pCopy.u('u_tex'), 0);
        this.tex(0, target.tex);
        this.draw();
      }
    }
    return target.tex;
  }

  // ── 프레임 ──────────────────────────────────────────────────────────
  // A separate target keeps the accumulated main image safe while a branch reuses both ping-pong buffers.
  private saveComposite(cur: WebGLTexture): void {
    this.composite ??= makeTarget(this.gl, this.w, this.h);
    this.begin(this.pCopy, this.composite);
    this.gl.uniform1i(this.pCopy.u('u_tex'), 0);
    this.tex(0, cur);
    this.draw();
  }

  private blendBranch(cur: WebGLTexture, blend: NonNullable<Branch['blend']>): WebGLTexture {
    const gl = this.gl;
    const target = this.dst(cur);
    const program = this.pBranch ??= compile(gl, S.VS_FULL, S.FS_BRANCH, 'branch');
    this.begin(program, target);
    gl.uniform1i(program.u('u_tex'), 0);
    gl.uniform1i(program.u('u_src'), 1);
    gl.uniform1f(program.u('u_mode'), BLEND_MODES.indexOf(blend.mode));
    gl.uniform1f(program.u('u_opacity'), blend.opacity);
    this.tex(0, this.composite!.tex);
    this.tex(1, cur);
    this.draw();
    return target.tex;
  }

  // Only read back a small image when tracking the generated chain. Each HUD or mask
  // sees its own input (including intervening effects), with independent motion history.
  private generatedTracks(cur: WebGLTexture, id: string, f: FrameInput): Track[] {
    const gl = this.gl;
    const scale = 160 / Math.max(this.w, this.h);
    const sample = this.tracking ??= makeTarget(gl, Math.max(2, Math.round(this.w * scale)), Math.max(2, Math.round(this.h * scale)));
    let entry = this.detectors.get(id);
    if (!entry || entry.doc.hud !== f.doc.hud || entry.time > f.time) {
      entry = { tracker: new Tracker(), time: -1, doc: f.doc, used: true };
      this.detectors.set(id, entry);
    }
    entry.used = true;
    const { tracker } = entry;
    const { hud } = f.doc;
    const dt = f.time - entry.time;
    if (dt >= 1 / 30 - 1e-6 || entry.doc !== f.doc) {
      this.begin(this.pCopy, sample);
      gl.uniform1i(this.pCopy.u('u_tex'), 0);
      this.tex(0, cur);
      this.draw();
      const { w, h } = sample;
      const data = this.trackPixels;
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const gray = this.trackGray.subarray(0, w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const j = ((h - 1 - y) * w + x) * 4;
        gray[y * w + x] = (data[j] * 54 + data[j + 1] * 183 + data[j + 2] * 19) >> 8;
      }
      const blobs = tracker.detect(gray, w, h, hud);
      if (dt === 0 || dt > .25) tracker.prime(blobs);
      else {
        tracker.update(blobs);
        tracker.step(dt, hud.smoothing);
      }
      entry.time = f.time;
      entry.doc = f.doc;
    }
    return tracker.visible(hud.maxBlobs);
  }

  private finishLayers() {
    this.masks.finish();
    this.layers.finish();
    this.generators.finish();
    for (const [id, entry] of this.detectors) {
      if (!entry.used) this.detectors.delete(id);
      entry.used = false;
    }
  }

  private runNode(cur: WebGLTexture, node: PipeNode, f: FrameInput, seen: Set<string>): WebGLTexture {
    this.curNode = node.id;
    if (this.trackInput && needsTracking(node)) {
      f = { ...f, tracks: this.generatedTracks(cur, node.id, f) };
    }
    if (node.type === 'stretch') return this.runStretch(cur, f);
    if (node.type === 'typo') return this.runTypo(cur, f);
    if (node.type === 'hud') return this.runHud(cur, f);
    const result = this.runShader(cur, node, f, seen);
    if (result !== cur && (isGenerator(node) || node.shader?.kind === 'ascii')) this.trackInput = true;
    return result;
  }

  render(f: FrameInput): void {
    // 손실된 컨텍스트에 그려 봐야 빈 프레임이다 — 호출자는 contextLost() 로 판단한다
    if (this.contextLost()) return;
    const gl = this.gl;
    const bg = hexToRgb(f.doc.bg);
    if (!this.base || (!this.hasSource && !hasGenerator(f.doc))) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.w, this.h);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    gl.bindVertexArray(this.vao);

    this.begin(this.pPrep, this.base);
    gl.uniform1i(this.pPrep.u('u_tex'), 0);
    gl.uniform3f(this.pPrep.u('u_bg'), bg[0], bg[1], bg[2]);
    this.tex(0, this.hasSource ? this.srcTex : this.black);
    this.draw();
    this.generatedChain = this.trackInput = false;

    // 전체 효과 OFF: 파이프라인(셰이더·타이포·HUD·스트레치)을 건너뛰고 원본만 그린다.
    // 노드 상태·히스토리는 그대로 두므로 다시 켜면 곧바로 원래 결과로 돌아온다.
    if (f.bypass) {
      this.curNode = null;
      this.begin(this.pPresent, null);
      gl.uniform1i(this.pPresent.u('u_tex'), 0);
      gl.uniform1i(this.pPresent.u('u_orig'), 1);
      gl.uniform3f(this.pPresent.u('u_balance'), 0, 0, 0);
      gl.uniform1f(this.pPresent.u('u_split'), -1);
      this.tex(0, this.base.tex);
      this.tex(1, this.base.tex);
      this.draw();
      return;
    }

    let cur = this.base.tex;
    const seen = new Set<string>();
    for (const node of f.doc.pipeline) if (node.enabled) cur = this.runNode(cur, node, f, seen);
    for (const branch of f.doc.branches) {
      if (!branch.blend?.opacity) continue;
      this.saveComposite(cur);
      this.generatedChain = this.trackInput = false;
      let layer = this.base.tex;
      for (const node of branch.pipeline) if (node.enabled) layer = this.runNode(layer, node, f, seen);
      cur = this.blendBranch(layer, branch.blend);
    }
    this.finishLayers();
    if (this.history.size > seen.size) {
      for (const [id, h] of this.history) {
        if (seen.has(id)) continue;
        freeTarget(gl, h.a);
        freeTarget(gl, h.b);
        this.history.delete(id);
      }
    }

    this.begin(this.pPresent, null);
    gl.uniform1i(this.pPresent.u('u_tex'), 0);
    gl.uniform1i(this.pPresent.u('u_orig'), 1);
    this.setBalance(balanceOutput(f));
    gl.uniform1f(this.pPresent.u('u_split'), f.split);
    this.tex(0, cur);
    this.tex(1, this.base.tex);
    this.draw();
  }

  private setBalance(enabled: boolean): void {
    const b = enabled ? this.balance : undefined;
    this.gl.uniform3f(this.pPresent.u('u_balance'), b?.retain ?? 0, b?.shadow ?? 0, b?.highlight ?? 0);
  }

  // ── Flow 미니 프리뷰 (탭 아틀라스) ─────────────────────────────────────
  /** 현재 텍스처를 기본 프레임버퍼(아틀라스)의 slot 번째 타일로 복사한다 */
  private copyTile(t: WebGLTexture, slot: number, cols: number, balance = false): TapRect {
    const gl = this.gl;
    const w = this.w;
    const h = this.h;
    const x = (slot % cols) * w;
    const y = Math.floor(slot / cols) * h;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // GL 기본 프레임버퍼는 좌하단 원점 → 2D 좌표 y 를 뒤집어 타일이 화면과 같은 방향(정립)으로 놓이게 한다
    gl.viewport(x, gl.drawingBufferHeight - y - h, w, h);
    const program = balance ? this.pPresent : this.pCopy;
    gl.useProgram(program.prog);
    gl.uniform1i(program.u('u_tex'), 0);
    if (balance) {
      this.setBalance(true);
      gl.uniform1i(program.u('u_orig'), 1);
      gl.uniform1f(program.u('u_split'), -1);
      this.tex(1, this.base!.tex);
    }
    this.tex(0, t);
    this.draw();
    return { x, y, w, h };
  }

  /**
   * 저해상도 탭 패스: render() 와 같은 노드 패스를 체인마다(메인·분기·떠 있는 노드) 돌리며
   * 노드마다 중간 결과를 캔버스의 타일(크기 = 렌더러 w×h)에 복사한다. 'source' 는 원본(배경 합성) 타일.
   * 꺼진 노드는 통과 이미지(앞 타일)를 가리킨다. 반환: 키 → 타일 위치. render() 경로와 독립적이다.
   */
  renderTaps(f: FrameInput, list: TapChain[], maxCols = 8): Map<string, TapRect> {
    const out = new Map<string, TapRect>();
    if (this.contextLost() || (!this.hasSource && !hasGenerator(f.doc)) || !this.base) return out;
    const gl = this.gl;
    const composite = list.some((ch) => ch.out === 'output' && f.doc.branches.some((b) => b.blend?.opacity));
    const slots = 1 + Number(composite) + list.reduce((a, c) => a + c.pipeline.length, 0);
    const cols = Math.max(1, Math.min(maxCols, slots));
    const rows = Math.ceil(slots / cols);
    // 아틀라스 크기는 늘리기만 한다(매 틱 재할당 방지)
    const needW = cols * this.w;
    const needH = rows * this.h;
    if (this.canvas.width < needW || this.canvas.height < needH) {
      this.canvas.width = Math.max(this.canvas.width, needW);
      this.canvas.height = Math.max(this.canvas.height, needH);
    }
    gl.bindVertexArray(this.vao);

    const bg = hexToRgb(f.doc.bg);
    this.begin(this.pPrep, this.base);
    gl.uniform1i(this.pPrep.u('u_tex'), 0);
    gl.uniform3f(this.pPrep.u('u_bg'), bg[0], bg[1], bg[2]);
    this.tex(0, this.hasSource ? this.srcTex : this.black);
    this.draw();

    let slot = 0;
    const srcRect = this.copyTile(this.base.tex, slot++, cols);
    out.set('source', srcRect);
    const seen = new Set<string>();
    for (const ch of list) {
      let cur = this.base.tex;
      this.generatedChain = this.trackInput = false;
      let rect = srcRect;
      let balance = f.doc.autoBalance;
      for (const node of ch.pipeline) {
        out.set(`before:${node.id}`, rect);
        if (node.enabled) {
          cur = this.runNode(cur, node, f, seen);
          if (replacesBase(node, f.time)) balance = false;
          rect = this.copyTile(cur, slot++, cols, balance);
        }
        out.set(node.id, rect);
      }
      if (ch.out) out.set(ch.out, rect);
      if (composite && ch.out === 'output') this.saveComposite(cur);
      if (composite && ch.blend) this.saveComposite(this.blendBranch(cur, ch.blend));
    }
    if (composite) out.set('output', this.copyTile(this.composite!.tex, slot++, cols, balanceOutput(f)));
    this.curNode = null;
    this.finishLayers();
    if (this.history.size > seen.size) {
      for (const [id, h] of this.history) {
        if (seen.has(id)) continue;
        freeTarget(gl, h.a);
        freeTarget(gl, h.b);
        this.history.delete(id);
      }
    }
    return out;
  }

  dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.restoreTimer);
    this.onEvent = null;
    this.saved = null;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
