// 시간 지연 이펙트용 프레임 링버퍼. 노드마다 최근 약 1초의 입력 휘도를 2D 텍스처 배열 하나에 보관한다.
// 톤 램프는 휘도만 읽으므로 R8 로 저장한다(1280×720 × 32장 ≈ 28MB).
import { compile, type GL, type Program } from './gl';
import { FRAME_COUNT, FRAME_STEP, HEAD } from './glsl';
import { VS_FULL } from './shaders';

/** 저장 해상도 상한(긴 변) — 4K 내보내기에서 메모리가 폭증하지 않게 한다 */
const MAX_SIDE = 1280;
const UNIT = 9;

const FS_STORE = `${HEAD}
uniform sampler2D u_tex;
void main() { o = vec4(dot(texture(u_tex, v_uv).rgb, vec3(0.2126, 0.7152, 0.0722))); }`;

interface Ring {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  head: number;
  count: number;
  /** 다음 칸으로 넘어가기까지 쌓인 시간 */
  acc: number;
  /** 바로 앞 레이어에 담긴 프레임의 나이(초) */
  lag: number;
  time: number;
}

export class FrameHistory {
  private rings = new Map<string, Ring>();
  private store?: Program;
  private empty?: WebGLTexture;
  constructor(private gl: GL) {}

  private texture(w: number, h: number, layers: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, w, h, layers);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, key, value);
    return tex;
  }

  /** 현재 입력을 저장한다. 타임라인 시각으로만 진행하므로 프리뷰와 내보내기의 지연이 같다. */
  push(id: string, input: WebGLTexture, time: number, width: number, height: number): void {
    const gl = this.gl;
    const k = Math.min(1, MAX_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    let ring = this.rings.get(id);
    if (!ring) {
      ring = { tex: this.texture(w, h, FRAME_COUNT), fbo: gl.createFramebuffer()!, w, h, head: 0, count: 1, acc: 0, lag: 0, time };
      this.rings.set(id, ring);
    }
    // 시크는 clearHistory 로 지워진다. 여기서 시간이 되감기면 영상이 루프한 것이므로 한 칸만 이어 붙인다.
    const delta = time < ring.time ? FRAME_STEP : time - ring.time;
    ring.time = time;
    ring.acc += delta;
    const steps = Math.floor(ring.acc / FRAME_STEP + 1e-4);
    ring.acc = Math.max(0, ring.acc - steps * FRAME_STEP);
    const fresh = Math.min(steps, FRAME_COUNT - 1);
    ring.lag = fresh ? delta - (fresh - 1) * FRAME_STEP : ring.lag + delta;

    const p = this.store ??= compile(gl, VS_FULL, FS_STORE, 'frames');
    gl.useProgram(p.prog);
    gl.uniform1i(p.u('u_tex'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.bindFramebuffer(gl.FRAMEBUFFER, ring.fbo);
    gl.viewport(0, 0, w, h);
    // 렌더가 밀려 건너뛴 칸은 현재 프레임으로 채운다. 맨 앞 칸은 매번 다시 써서 항상 현재 입력과 같다.
    for (let i = fresh ? 1 : 0; i <= fresh; i++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, ring.tex, 0, (ring.head + i) % FRAME_COUNT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    ring.head = (ring.head + fresh) % FRAME_COUNT;
    ring.count = Math.min(FRAME_COUNT, ring.count + fresh);
  }

  /** sampler2DArray 는 히스토리가 없어도 다른 샘플러와 겹치지 않는 유닛에 묶여 있어야 한다. */
  bind(p: Program, id: string): void {
    const gl = this.gl;
    const ring = this.rings.get(id);
    const tex = ring?.tex ?? (this.empty ??= this.texture(1, 1, 1));
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.uniform1i(p.u('u_frames'), UNIT);
    gl.uniform1i(p.u('u_frameHead'), ring?.head ?? 0);
    gl.uniform1i(p.u('u_frameCount'), ring?.count ?? 0);
    gl.uniform1f(p.u('u_frameLag'), Math.max(1e-4, ring?.lag ?? 0));
  }

  /** 이번 프레임에 쓰지 않은 노드의 버퍼를 해제한다 (인자가 없으면 전부) */
  prune(used?: Set<string>): void {
    for (const [id, ring] of this.rings) {
      if (used?.has(id)) continue;
      this.gl.deleteFramebuffer(ring.fbo);
      this.gl.deleteTexture(ring.tex);
      this.rings.delete(id);
    }
  }
}
