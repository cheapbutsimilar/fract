// UI 전역 액션 (파일 선택, Inspire 등)
import { engine } from '../engine/engine';
import { saveEntry, useLibrary } from '../state/library';
import { tr } from '../state/i18n';
import { INSPIRE_PAIRS, LOOKS, SAMPLES, type Sample } from '../state/presets';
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

export async function openFiles(files: File[], remember = true): Promise<void> {
  if (files.length) userMedia = true;
  const owner = useLibrary.getState().owner;
  for (const f of files) {
    if (await engine.loadFile(f) && remember) {
      await saveEntry({ kind: 'media', name: f.name, mime: f.type, size: f.size }, f, false, owner);
    }
  }
}

export const MEDIA_ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,.mp3,.wav';
export const AUDIO_ACCEPT = 'audio/mpeg,audio/wav,audio/*,.mp3,.wav';

let inspiring = false;

/** 진입 화면에 바로 까는 대표 샘플 — 프리즘 버스트 60fps 소스 영상 */
export const ENTRY_SAMPLE_FILE = 'v4-prism-burst.mp4';

interface RotStep {
  file: string;
  look: string;
}

/**
 * Inspire 순환 — presets.ts 의 INSPIRE_PAIRS(미디어 38개 ↔ 룩 1:1 큐레이션)가 그대로 순서가 된다.
 * 진입 영상(v4) 다음에 이미지 한 장, 영상 한 편씩 번갈아 나오고, 남은 이미지로 끝까지 돈 뒤 처음으로 돌아간다.
 * 없는 샘플·없는 룩은 건너뛰어 표가 조금 틀어져도 순환이 깨지지 않는다.
 */
function buildRotation(): RotStep[] {
  const known = new Set(SAMPLES.map((s) => s.file));
  const looks = new Set(LOOKS.map((l) => l.id));
  const out = INSPIRE_PAIRS.filter((p) => known.has(p.file) && looks.has(p.look))
    .map((p) => ({ file: p.file, look: p.look }));
  return out.length ? out : [{ file: ENTRY_SAMPLE_FILE, look: ENTRY_LOOK_ID }];
}

const ROTATION = buildRotation();
let rotationIdx = 0;

/** 수동으로 샘플을 고르면 순환 위치도 그 자리로 맞춘다 */
function syncRotation(file: string): void {
  const idx = ROTATION.findIndex((r) => r.file === file);
  if (idx >= 0) rotationIdx = idx;
}

const findSample = (file: string): Sample | undefined => SAMPLES.find((s) => s.file === file);

/** 샘플(퍼블릭 도메인) 미디어를 스테이지에 올린다 — 이미지·영상 모두 */
async function loadSampleFile(file: string): Promise<void> {
  const s = findSample(file);
  if (!s) return;
  await engine.loadUrl(`./samples/${s.file}`, s.file, { muted: s.kind === 'video' });
}

/** Inspire: 샘플과 룩을 정해진 순서대로 함께 바꾼다 */
export async function inspire(): Promise<void> {
  if (inspiring) return;
  inspiring = true;
  const st = useStore.getState();
  try {
    rotationIdx = (rotationIdx + 1) % ROTATION.length;
    const step = ROTATION[rotationIdx];
    userMedia = true;
    await loadSampleFile(step.file);
    st.applyLook(step.look);
    st.notify(LOOKS.find((l) => l.id === step.look)?.name ?? step.look);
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
  syncRotation(s.file);
  try {
    await loadSampleFile(s.file);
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
let entryRun: Promise<void> | null = null;

/**
 * 소스가 없을 때 대표 샘플(영상)을 올려 첫 화면을 바로 살린다(룩은 저장본이 있으면 건드리지 않는다).
 * 여러 번 불려도 한 번만 실행된다.
 */
export function ensureEntryMedia(): Promise<void> {
  if (entryRun) return entryRun;
  if (userMedia || useStore.getState().source) return Promise.resolve();
  entryRun = (async () => {
    // 진입 샘플은 영상 고정 — 저장본이 있어도 사용자가 올린 미디어가 없으면 영상부터 보여 준다
    const s = findSample(ENTRY_SAMPLE_FILE) ?? SAMPLES[0];
    try {
      // 내려받기만 먼저 하고, 그 사이 사용자가 파일을 올렸으면 양보한다(덮어쓰기 방지)
      const res = await fetch(`./samples/${s.file}`);
      if (!res.ok) throw new Error(`fetch ${s.file} ${res.status}`);
      const blob = await res.blob();
      if (userMedia || useStore.getState().source) return;
      syncRotation(s.file);
      const type = blob.type || (s.kind === 'video' ? 'video/mp4' : 'image/jpeg');
      await engine.loadFile(new File([blob], s.file, { type }), { muted: s.kind === 'video' });
    } catch (e) {
      console.error(e);
      entryRun = null;
    }
  })();
  return entryRun;
}
