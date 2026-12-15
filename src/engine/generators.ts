import { MAX_PARTICLES, POINT_FS, POINT_VS } from '../fx/generators';
import type { ShaderState } from '../state/types';
import { compile, freeTarget, makeTarget, makeTexture, type GL, type Program, type Target } from './gl';
import { layerImage } from './layers';
import { drawHeadline, FONT_SANS } from './typo';

// Only sample targets when text, image or aspect changes. A stable sequence keeps point IDs
// independent of the count slider, frame number, render resolution and node ID.
function destinations(source: string | HTMLImageElement | undefined, aspect: number) {
  const points = new Float32Array(MAX_PARTICLES * 2);
  if (!source) return points.fill(3);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (typeof source === 'string') {
    ctx.font = `900 120px ${FONT_SANS}`;
    ctx.fillStyle = '#fff';
    const line = source.replace(/\s+/g, ' ');
    const m = ctx.measureText(line);
    const k = 488 / Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
      m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    ctx.scale(k, k);
    ctx.fillText(line, m.actualBoundingBoxLeft + 12 / k, m.actualBoundingBoxAscent + 12 / k);
  } else {
    const k = 512 / Math.max(source.naturalWidth, source.naturalHeight, 1);
    ctx.drawImage(source, 0, 0, source.naturalWidth * k, source.naturalHeight * k);
  }
  const pixels = ctx.getImageData(0, 0, 512, 512).data;
  const hits: number[] = [];
  let left = 512, top = 512, right = 0, bottom = 0;
  for (let i = 0; i < pixels.length / 4; i++) {
    if (pixels[i * 4 + 3] < 96) continue;
    const x = i % 512, y = i >> 9;
    hits.push(i);
    left = Math.min(x, left); right = Math.max(x, right);
    top = Math.min(y, top); bottom = Math.max(y, bottom);
  }
  if (!hits.length) return points.fill(3); // Empty glyphs or pending uploads stay outside the viewport.
  const scale = 1.67 / Math.max((right - left + 1) / aspect, bottom - top + 1);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const hit = hits[Math.floor(((i * .61803398875) % 1) * hits.length)];
    points[2 * i] = (hit % 512 - (left + right) / 2 + (i * .754877666 % 1) - .5) * scale / aspect;
    points[2 * i + 1] = ((top + bottom) / 2 - (hit >> 9) + (i * .569840291 % 1) - .5) * scale;
  }
  return points;
}

interface Atlas {
  tex: WebGLTexture;
  key: string;
  lines: number;
}
interface Points {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  text?: string;
  image?: HTMLImageElement;
  aspect?: number;
}

/** Context-local caches. Particle nodes share one scratch framebuffer but keep their own VAOs. */
export class GeneratorTextures {
  private atlases = new Map<string, Atlas>();
  private points = new Map<string, Points>();
  private used = new Map<string, 'type' | 'particles'>();
  private program?: Program;
  private target: Target | null = null;
  constructor(private gl: GL) {}

  headline(id: string, st: ShaderState, w: number, h: number) {
    this.used.set(id, 'type');
    const text = st.text ?? '';
    const pairing = st.p.pairing ?? 0;
    const key = [w, h, pairing, document.fonts.status, text].join(':');
    const atlas = this.atlases.get(id);
    if (atlas?.key === key) return atlas;
    const gl = this.gl;
    const tex = atlas?.tex ?? makeTexture(gl);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = Math.max(1, Math.round(.88*h));
    const lines = drawHeadline(canvas.getContext('2d')!, text, pairing);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    const entry = { tex, lines, key };
    this.atlases.set(id, entry);
    return entry;
  }

  particles(id: string, st: ShaderState, w: number, h: number, count: number, uniforms: (p: Program) => void) {
    const gl = this.gl;
    this.used.set(id, 'particles');
    const program = this.program ??= compile(gl, POINT_VS, POINT_FS, 'particle morph');
    if (!this.target || this.target.w !== w || this.target.h !== h) {
      freeTarget(gl, this.target);
      this.target = makeTarget(gl, w, h);
    }
    let entry = this.points.get(id);
    if (!entry) {
      entry = { vao: gl.createVertexArray()!, buffers: [gl.createBuffer()!, gl.createBuffer()!] };
      this.points.set(id, entry);
    }
    gl.bindVertexArray(entry.vao);
    const text = st.text ?? '';
    const image = layerImage(st.mediaId);
    const aspect = w / h;
    if (entry.aspect !== aspect || entry.text !== text || entry.image !== image) {
      [text, image].forEach((source, slot) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffers[slot]);
        gl.bufferData(gl.ARRAY_BUFFER, destinations(source, aspect), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0);
      });
      Object.assign(entry, { text, image, aspect });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program.prog);
    uniforms(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, Math.round(Math.min(MAX_PARTICLES, Math.max(10000, count))));
    gl.disable(gl.BLEND);
    return { tex: this.target.tex, lines: 0 };
  }

  invalidateFonts() {
    for (const atlas of this.atlases.values()) atlas.key = '';
    for (const entry of this.points.values()) entry.text = undefined;
  }

  finish() {
    const gl = this.gl;
    for (const [id, atlas] of this.atlases) {
      if (this.used.get(id) === 'type') continue;
      gl.deleteTexture(atlas.tex);
      this.atlases.delete(id);
    }
    for (const [id, entry] of this.points) {
      if (this.used.get(id) === 'particles') continue;
      gl.deleteVertexArray(entry.vao);
      for (const b of entry.buffers) gl.deleteBuffer(b);
      this.points.delete(id);
    }
    if (!this.points.size && this.target) {
      freeTarget(gl, this.target);
      this.target = null;
    }
    this.used.clear();
  }
}
