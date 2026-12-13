// 오디오 리액티브: 자체 FFT 로 24밴드/베이스/트레블을 뽑는다.
// 라이브(AnalyserNode 시간영역 샘플)와 오프라인 내보내기(디코딩된 PCM)가 같은 Spectrum 코드를 지나므로 결과가 일치한다.
import type { ReactiveParams } from '../state/types';
import { BANDS } from '../state/runtime';

export const FFT_SIZE = 2048;

/** 반복 radix-2 FFT */
class FFT {
  private rev: Uint32Array;
  private cos: Float32Array;
  private sin: Float32Array;
  re: Float32Array;
  im: Float32Array;
  constructor(readonly n: number) {
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.re = new Float32Array(n);
    this.im = new Float32Array(n);
  }
  forward(input: Float32Array, window: Float32Array): void {
    const { n, rev, re, im, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      re[rev[i]] = input[i] * window[i];
      im[rev[i]] = 0;
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const tr = re[i + j + half] * cos[k] + im[i + j + half] * sin[k];
          const ti = im[i + j + half] * cos[k] - re[i + j + half] * sin[k];
          re[i + j + half] = re[i + j] - tr;
          im[i + j + half] = im[i + j] - ti;
          re[i + j] += tr;
          im[i + j] += ti;
        }
      }
    }
  }
}

export class Spectrum {
  bands = new Float32Array(BANDS);
  mid = 0;
  rms = 0;
  bass = 0;
  treble = 0;
  level = 0;
  private fft = new FFT(FFT_SIZE);
  private window = new Float32Array(FFT_SIZE);
  private raw = new Float32Array(BANDS);

  constructor() {
    for (let i = 0; i < FFT_SIZE; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
  }

  reset(): void {
    this.bands.fill(0);
    this.bass = this.mid = this.treble = this.level = this.rms = 0;
  }

  /** samples: FFT_SIZE 길이의 모노 PCM */
  process(samples: Float32Array, sampleRate: number, r: ReactiveParams, dt: number): void {
    let energy = 0;
    for (const v of samples) energy += v * v;
    this.rms = Math.min(1, Math.sqrt(energy / samples.length));
    this.fft.forward(samples, this.window);
    const { re, im } = this.fft;
    const binHz = sampleRate / FFT_SIZE;
    const lo = 32;
    const hi = Math.min(16000, sampleRate / 2 - binHz);
    for (let b = 0; b < BANDS; b++) {
      const f0 = lo * Math.pow(hi / lo, b / BANDS);
      const f1 = lo * Math.pow(hi / lo, (b + 1) / BANDS);
      let i0 = Math.floor(f0 / binHz);
      let i1 = Math.ceil(f1 / binHz);
      i0 = Math.max(1, i0);
      i1 = Math.max(i0 + 1, Math.min(FFT_SIZE / 2, i1));
      let sum = 0;
      for (let i = i0; i < i1; i++) {
        const m = (re[i] * re[i] + im[i] * im[i]) / ((FFT_SIZE / 4) * (FFT_SIZE / 4));
        sum += m;
      }
      const rms = Math.sqrt(sum / (i1 - i0));
      const db = 20 * Math.log10(rms + 1e-9) + (b / (BANDS - 1)) * 16;
      // -50dB → 0, -12dB → 1 로 매핑한 뒤 약한 확장(^1.35)으로 피크와 골의 차이를 키운다
      const lin = Math.max(0, Math.min(1, (db + 50) / 38));
      this.raw[b] = Math.pow(lin, 1.35) * (r.bandGains[b] ?? 1) * r.gain;
    }
    this.smooth(dt);
  }

  /** 오디오가 없을 때: 사인/스텝 리듬 LFO 로 밴드를 합성한다 (loop: 0..1 위상) */
  synth(loop: number, r: ReactiveParams, dt: number): void {
    let bass: number;
    let treble: number;
    const steps = Math.max(2, r.steps);
    if (r.lfoShape === 'sine') {
      bass = 0.5 - 0.5 * Math.cos(2 * Math.PI * loop * (steps / 2));
      treble = 0.5 - 0.5 * Math.cos(2 * Math.PI * loop * steps * 2);
    } else {
      const pos = loop * steps;
      const idx = Math.floor(pos) % steps;
      const fr = pos - Math.floor(pos);
      const kick = idx % 2 === 0 || idx % 8 === 3;
      bass = kick ? Math.exp(-fr * 4.2) : 0;
      const hpos = pos * 2;
      const hfr = hpos - Math.floor(hpos);
      const accent = Math.floor(hpos) % 2 === 1 ? 1 : 0.55;
      treble = Math.exp(-hfr * 6.5) * accent;
    }
    for (let b = 0; b < BANDS; b++) {
      const f = b / (BANDS - 1);
      const lowShape = Math.exp(-f * f * 22);
      const highShape = Math.exp(-(1 - f) * (1 - f) * 14);
      const mid = 0.18 * Math.sin(Math.PI * f) * (0.4 + 0.6 * bass);
      this.raw[b] = Math.min(1, bass * lowShape * 0.95 + treble * highShape * 0.85 + mid) * (r.bandGains[b] ?? 1) * r.gain;
    }
    this.smooth(dt, true);
    this.rms = Math.min(1, Math.sqrt(this.bands.reduce((sum, v) => sum + v * v, 0) / BANDS));
  }

  private smooth(dt: number, snappy = false): void {
    const attack = snappy ? 1 : 1 - Math.exp(-dt * 48);
    const release = 1 - Math.exp(-dt * (snappy ? 30 : 13));
    let lo = 0;
    let hi = 0;
    let all = 0;
    for (let b = 0; b < BANDS; b++) {
      const v = Math.min(1.5, this.raw[b]);
      const cur = this.bands[b];
      this.bands[b] = cur + (v - cur) * (v > cur ? attack : release);
      all += this.bands[b];
      if (b < 6) lo += this.bands[b];
      if (b >= 16) hi += this.bands[b];
    }
    this.bass = Math.min(1, lo / 6);
    this.mid = Math.max(0, Math.min(1, (all - lo - hi) / 10));
    this.treble = Math.min(1, hi / 8);
    this.level = Math.min(1, all / BANDS);
  }
}

/** 디코딩된 버퍼에서 시각 t 직전 FFT_SIZE 샘플(모노 믹스)을 꺼낸다 — 오프라인 내보내기용 */
export function sliceMono(buf: AudioBuffer, t: number, out: Float32Array): Float32Array {
  const end = Math.floor((t % buf.duration) * buf.sampleRate);
  const start = end - FFT_SIZE;
  const ch = buf.numberOfChannels;
  out.fill(0);
  for (let c = 0; c < ch; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = start + i;
      if (idx >= 0 && idx < data.length) out[i] += data[idx] / ch;
    }
  }
  return out;
}

/** 웹 오디오 재생 + 실시간 분석 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;
  el: HTMLAudioElement | null = null;
  buffer: AudioBuffer | null = null;
  /** 비디오 파일 자체의 오디오 트랙(디코딩본) — MP4 내보내기·오프라인 FFT 용 */
  videoBuffer: AudioBuffer | null = null;
  peaks: Float32Array | null = null;
  private url: string | null = null;
  private elSource: MediaElementAudioSourceNode | null = null;
  private videoSource: MediaElementAudioSourceNode | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private td = new Float32Array(FFT_SIZE);

  private ensure(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = FFT_SIZE;
      this.analyser.smoothingTimeConstant = 0;
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  get hasFile(): boolean {
    return !!this.el;
  }
  get hasVideoAudio(): boolean {
    return !!this.videoSource;
  }
  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  async load(file: File): Promise<{ duration: number }> {
    const ctx = this.ensure();
    const data = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(data);
    this.unload();
    this.buffer = buffer;
    this.peaks = computePeaks(this.buffer, 1200);
    this.url = URL.createObjectURL(file);
    const el = new Audio(this.url);
    el.loop = true;
    el.preload = 'auto';
    this.el = el;
    this.elSource = ctx.createMediaElementSource(el);
    this.elSource.connect(this.analyser!);
    return { duration: this.buffer.duration };
  }

  unload(): void {
    if (this.el) {
      this.el.pause();
      this.elSource?.disconnect();
      this.el.src = '';
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.el = null;
    this.elSource = null;
    this.url = null;
    this.buffer = null;
    this.peaks = null;
  }

  /** 비디오 자체 오디오 트랙을 분석기에 연결 (요소당 한 번만 가능) */
  attachVideo(video: HTMLVideoElement): void {
    if (this.videoEl === video) return;
    this.detachVideo();
    try {
      const ctx = this.ensure();
      this.videoSource = ctx.createMediaElementSource(video);
      this.videoSource.connect(this.analyser!);
      this.videoEl = video;
    } catch {
      this.videoSource = null;
      this.videoEl = null;
    }
  }

  detachVideo(): void {
    this.videoSource?.disconnect();
    this.videoSource = null;
    this.videoEl = null;
    this.videoBuffer = null;
  }

  /** 비디오 파일에서 오디오 트랙을 디코딩해 둔다 (없으면 조용히 무시) */
  async decodeVideoTrack(file: File, video: HTMLVideoElement): Promise<void> {
    if (file.size > 400 * 1024 * 1024) return;
    try {
      const buf = await this.ensure().decodeAudioData(await file.arrayBuffer());
      if (this.videoEl === video) this.videoBuffer = buf;
    } catch {
      /* 오디오 트랙이 없는 영상 */
    }
  }

  play(time: number): void {
    void this.ctx?.resume();
    if (!this.el || !this.buffer) return;
    const t = time % this.buffer.duration;
    if (Math.abs(this.el.currentTime - t) > 0.12) this.el.currentTime = t;
    void this.el.play().catch(() => undefined);
  }

  pause(): void {
    this.el?.pause();
  }

  seek(time: number): void {
    if (this.el && this.buffer) this.el.currentTime = time % this.buffer.duration;
  }

  /** 현재 재생 중인 신호의 시간영역 샘플 */
  sample(): Float32Array | null {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') return null;
    this.analyser.getFloatTimeDomainData(this.td);
    return this.td;
  }
}

function computePeaks(buf: AudioBuffer, n: number): Float32Array {
  const out = new Float32Array(n);
  const data = buf.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / n));
  for (let i = 0; i < n; i++) {
    let m = 0;
    const s = i * step;
    for (let j = 0; j < step; j += 8) {
      const v = Math.abs(data[s + j] ?? 0);
      if (v > m) m = v;
    }
    out[i] = m;
  }
  return out;
}

export function mapReact(src: 'bass' | 'treble' | 'level', amount: number, s: { bass: number; treble: number; level: number }): number {
  return (src === 'bass' ? s.bass : src === 'treble' ? s.treble : s.level) * amount;
}
