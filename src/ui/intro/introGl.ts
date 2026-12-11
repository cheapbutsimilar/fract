// 인트로 WebGL2 렌더러 — 자체 캔버스/컨텍스트, 풀스크린 패스 1개.
// 스튜디오 엔진과 리소스를 공유하지 않으며 dispose()에서 컨텍스트까지 해제한다.

import { INTRO_FS, INTRO_VS } from './introShader';
import type { SimState } from './introSim';
import type { WordmarkMask } from './wordmark';

export interface IntroFrame {
  sim: SimState;
  ptr: { x: number; y: number } | null;
  ptrOn: number;
  fadeIn: number;
  exit: number;
  calm: boolean;
  /** 가독성을 위해 어둡게 누를 텍스트 영역(CSS px, 뷰포트 기준) */
  safe: DOMRect | null;
}

const UNIFORMS = [
  'u_res', 'u_k', 'u_time', 'u_bass', 'u_treble', 'u_hit', 'u_hitPos', 'u_ptr', 'u_ptrOn',
  'u_in', 'u_exit', 'u_calm', 'u_blob', 'u_wm', 'u_wmRect', 'u_hasWm', 'u_safe', 'u_wmLv', 'u_ptrR',
] as const;
type U = (typeof UNIFORMS)[number];

/** 총 픽셀 수 상한 (4K급 화면에서도 프레임 예산 유지) */
const MAX_PIXELS = 4.2e6;

export class IntroGL {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram | null = null;
  private loc = {} as Record<U, WebGLUniformLocation | null>;
  private wmTex: WebGLTexture | null = null;
  private wm: WordmarkMask | null = null;
  private blobBuf = new Float32Array(9);
  /** CSS px → GL px 배율 */
  k = 1;
  cssW = 1;
  cssH = 1;
  /** 적응형 품질 배율 (프레임이 밀리면 Intro 루프가 낮춘다) */
  quality = 1;

  private constructor(readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  /** WebGL2 미지원·셰이더 실패 시 null → 호출 측에서 CSS 폴백 */
  static create(canvas: HTMLCanvasElement): IntroGL | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;
    const r = new IntroGL(canvas, gl);
    return r.init() ? r : null;
  }

  /** 컨텍스트 복구 시에도 다시 호출된다 */
  init(): boolean {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        console.warn('[intro] shader', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, INTRO_VS);
    const fs = sh(gl.FRAGMENT_SHADER, INTRO_FS);
    if (!vs || !fs) return false;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.warn('[intro] link', gl.getProgramInfoLog(prog));
      return false;
    }
    this.prog = prog;
    for (const u of UNIFORMS) this.loc[u] = gl.getUniformLocation(prog, u);
    this.wmTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.wmTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    if (this.wm) this.setWordmark(this.wm);
    return true;
  }

  /** CSS 크기 기준으로 드로잉 버퍼 재설정 (DPR 상한 2) */
  resize(cssW: number, cssH: number) {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    let k = Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2) * this.quality);
    if (this.cssW * this.cssH * k * k > MAX_PIXELS) k = Math.sqrt(MAX_PIXELS / (this.cssW * this.cssH));
    this.k = k;
    const w = Math.round(this.cssW * k);
    const h = Math.round(this.cssH * k);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  setWordmark(m: WordmarkMask | null) {
    this.wm = m;
    const gl = this.gl;
    if (!m || !this.wmTex || gl.isContextLost()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.wmTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, m.canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  /** CSS px (좌상단 원점) → GL px (좌하단 원점) */
  private gx(x: number) {
    return x * this.k;
  }
  private gy(y: number) {
    return (this.cssH - y) * this.k;
  }

  render(f: IntroFrame) {
    const gl = this.gl;
    if (!this.prog || gl.isContextLost()) return;
    const L = this.loc;
    const { sim } = f;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    gl.uniform2f(L.u_res, this.canvas.width, this.canvas.height);
    gl.uniform1f(L.u_k, this.k);
    gl.uniform1f(L.u_time, sim.t);
    gl.uniform1f(L.u_bass, sim.bass);
    gl.uniform1f(L.u_treble, sim.treble);
    gl.uniform1f(L.u_hit, sim.hit);
    gl.uniform2f(L.u_hitPos, this.gx(sim.hitX), this.gy(sim.hitY));
    gl.uniform2f(L.u_ptr, f.ptr ? this.gx(f.ptr.x) : -1e4, f.ptr ? this.gy(f.ptr.y) : -1e4);
    gl.uniform1f(L.u_ptrOn, f.ptrOn);
    gl.uniform1f(L.u_in, f.fadeIn);
    gl.uniform1f(L.u_exit, f.exit);
    gl.uniform1f(L.u_calm, f.calm ? 1 : 0);
    sim.blobs.forEach((b, i) => {
      this.blobBuf[i * 3] = this.gx(b.x);
      this.blobBuf[i * 3 + 1] = this.gy(b.y);
      this.blobBuf[i * 3 + 2] = b.r * this.k;
    });
    gl.uniform3fv(L.u_blob, this.blobBuf);
    const m = this.wm;
    gl.uniform1f(L.u_hasWm, m ? 1 : 0);
    // 블록 최대 크기 ≈ 글자 높이의 1/7 → 작은 화면에서도 글자 형태가 남는다
    const lv = m ? Math.max(1, Math.min(5, Math.floor(Math.log2(Math.max(2, (m.height - m.pad * 2) / 7))))) : 0;
    gl.uniform1f(L.u_wmLv, lv);
    gl.uniform1f(L.u_ptrR, Math.max(120, Math.min(260, Math.min(this.cssW, this.cssH) * 0.3)) * this.k);
    if (m) gl.uniform4f(L.u_wmRect, this.gx(m.left), this.gy(m.top + m.height), m.width * this.k, m.height * this.k);
    const s = f.safe;
    if (s) gl.uniform4f(L.u_safe, this.gx(s.left), this.gy(s.bottom), this.gx(s.right), this.gy(s.top));
    else gl.uniform4f(L.u_safe, -1e5, -1e5, -1e5, -1e5);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.wmTex);
    gl.uniform1i(L.u_wm, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    const gl = this.gl;
    if (!gl.isContextLost()) {
      if (this.prog) gl.deleteProgram(this.prog);
      if (this.wmTex) gl.deleteTexture(this.wmTex);
    }
    this.prog = null;
    this.wmTex = null;
    this.wm = null;
    // 컨텍스트를 즉시 반납해 브라우저의 활성 컨텍스트 한도를 잡아먹지 않게 한다
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
