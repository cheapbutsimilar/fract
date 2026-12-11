// UI 전역 액션 (파일 선택, Inspire 등)
import { engine } from '../engine/engine';
import { SAMPLES } from '../state/presets';
import { useStore } from '../state/store';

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

export async function openFiles(files: File[]): Promise<void> {
  for (const f of files) await engine.loadFile(f);
}

export const MEDIA_ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,.mp3,.wav';
export const AUDIO_ACCEPT = 'audio/mpeg,audio/wav,audio/*,.mp3,.wav';

let lastSample = -1;
let inspiring = false;

/** Inspire: 퍼블릭 도메인 샘플 + 룩을 한 번에 바꾼다 */
export async function inspire(): Promise<void> {
  if (inspiring) return;
  inspiring = true;
  const st = useStore.getState();
  try {
    let i = Math.floor(Math.random() * SAMPLES.length);
    if (i === lastSample) i = (i + 1) % SAMPLES.length;
    lastSample = i;
    const s = SAMPLES[i];
    await engine.loadUrl(`./samples/${s.file}`, s.title);
    st.shuffle();
  } catch (e) {
    console.error(e);
    st.notify('샘플을 불러오지 못했습니다');
  } finally {
    inspiring = false;
  }
}

export async function loadSample(index: number): Promise<void> {
  const s = SAMPLES[index];
  if (!s) return;
  lastSample = index;
  try {
    await engine.loadUrl(`./samples/${s.file}`, s.title);
  } catch (e) {
    console.error(e);
    useStore.getState().notify('샘플을 불러오지 못했습니다');
  }
}

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}
