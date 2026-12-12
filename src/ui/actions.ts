// UI 전역 액션 (파일 선택, Inspire 등)
import { engine } from '../engine/engine';
import { tr } from '../state/i18n';
import { LOOKS, SAMPLES } from '../state/presets';
import { ENTRY_LOOK_ID, useStore } from '../state/store';

export function pickFiles(accept: string): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => {
    const files = Array.from(input.files ?? []);
    void openFiles(files);
  };
  input.click();
}

/** 사용자가 직접 미디어를 올렸는가 — 진입 자동 샘플이 이를 덮어쓰지 않게 한다 */
let userMedia = false;

export async function openFiles(files: File[]): Promise<void> {
  if (files.length) userMedia = true;
  for (const f of files) await engine.loadFile(f);
}

export const MEDIA_ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,.mp3,.wav';
export const AUDIO_ACCEPT = 'audio/mpeg,audio/wav,audio/*,.mp3,.wav';

let lastSample = -1;
let inspiring = false;

/** 시그니처 룩 — Inspire 가 샘플과 함께 우선 보여 준다 */
const SIGNATURE = LOOKS.filter((l) => l.signature);

async function loadSampleByFile(file: string | undefined, fallbackIndex: number): Promise<void> {
  userMedia = true;
  const idx = file ? SAMPLES.findIndex((s) => s.file === file) : -1;
  const i = idx >= 0 ? idx : fallbackIndex;
  lastSample = i;
  const s = SAMPLES[i];
  await engine.loadUrl(`./samples/${s.file}`, s.title);
}

/** Inspire: 퍼블릭 도메인 샘플 + 룩을 한 번에 바꾼다 (시그니처 룩 우선) */
export async function inspire(): Promise<void> {
  if (inspiring) return;
  inspiring = true;
  const st = useStore.getState();
  try {
    let i = Math.floor(Math.random() * SAMPLES.length);
    if (i === lastSample) i = (i + 1) % SAMPLES.length;
    if (SIGNATURE.length && Math.random() < 0.6) {
      // 낮은 문턱, 높은 완성도: 시그니처 룩 + 어울리는 샘플을 바로 보여 준다
      const spec = SIGNATURE[Math.floor(Math.random() * SIGNATURE.length)];
      await loadSampleByFile(spec.sample, i);
      st.applyLook(spec.id);
      st.notify(`Signature · ${spec.name}`);
    } else {
      const s = SAMPLES[i];
      await engine.loadUrl(`./samples/${s.file}`, s.title);
      st.shuffle();
    }
  } catch (e) {
    console.error(e);
    st.notify(tr('샘플을 불러오지 못했습니다', st.lang));
  } finally {
    inspiring = false;
  }
}

export async function loadSample(index: number): Promise<void> {
  const s = SAMPLES[index];
  if (!s) return;
  userMedia = true;
  lastSample = index;
  try {
    await engine.loadUrl(`./samples/${s.file}`, s.title);
  } catch (e) {
    console.error(e);
    const st = useStore.getState();
    st.notify(tr('샘플을 불러오지 못했습니다', st.lang));
  }
}

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

// ── 진입 자동 샘플 ──────────────────────────────────────────────────
/** 시그니처 룩이 없을 때 쓰는 샘플 */
const ENTRY_SAMPLE = '13-matrix-rain.jpg';

let entryRun: Promise<void> | null = null;

/**
 * 소스가 없을 때 대표 샘플을 올려 첫 화면을 바로 살린다(룩은 저장본이 있으면 건드리지 않는다).
 * 여러 번 불려도 한 번만 실행된다.
 */
export function ensureEntryMedia(): Promise<void> {
  if (entryRun) return entryRun;
  if (userMedia || useStore.getState().source) return Promise.resolve();
  entryRun = (async () => {
    const spec = LOOKS.find((l) => l.id === ENTRY_LOOK_ID) ?? LOOKS.find((l) => l.signature) ?? LOOKS[0];
    const file = spec.sample ?? ENTRY_SAMPLE;
    const idx = SAMPLES.findIndex((s) => s.file === file);
    const s = SAMPLES[idx >= 0 ? idx : 0];
    try {
      // 내려받기만 먼저 하고, 그 사이 사용자가 파일을 올렸으면 양보한다(덮어쓰기 방지)
      const res = await fetch(`./samples/${s.file}`);
      if (!res.ok) throw new Error(`fetch ${s.file} ${res.status}`);
      const blob = await res.blob();
      if (userMedia || useStore.getState().source) return;
      lastSample = idx;
      await engine.loadFile(new File([blob], s.file, { type: blob.type || 'image/jpeg' }));
    } catch (e) {
      console.error(e);
      entryRun = null;
    }
  })();
  return entryRun;
}
