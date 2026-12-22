// 프리셋 썸네일: 소스가 바뀔 때 룩마다 "한 번만" 작은 오프스크린 렌더러로 그려 dataURL 로 캐시한다.
// 매 프레임 라이브 렌더링(스피너)은 하지 않는다 — 좌측 탐색기는 정적 <img> 만 보여준다.
import { buildLook, LOOKS } from '../state/presets';
import { useStore } from '../state/store';
import { engine } from './engine';
import { analyze, buildCells } from './quadtree';
import { needsTracking, trackingParams } from './masks';
import { ZERO_SIGNALS } from './mods';
import { Renderer } from './renderer';
import { toGray, Tracker } from './tracker';

const THUMB_SIDE = 480;
let renderer: Renderer | null = null;
let token = 0;
let fallback: HTMLCanvasElement | null = null;

async function fallbackSource(): Promise<HTMLCanvasElement | null> {
  if (fallback) return fallback;
  try {
    const res = await fetch('./samples/thumbs/21-seoul-ascent.jpg');
    const bmp = await createImageBitmap(await res.blob());
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    fallback = c;
    return c;
  } catch {
    return null;
  }
}

export async function generateThumbs(): Promise<void> {
  const my = ++token;
  const src = engine.snapshot(THUMB_SIDE) ?? (await fallbackSource());
  if (!src || my !== token) return;
  // 복구에 실패했거나 아직 손실 상태인 렌더러는 버리고 새로 만든다(빈 썸네일 캐시 방지)
  if (renderer?.contextLost()) {
    renderer.dispose();
    renderer = null;
  }
  try {
    if (!renderer) renderer = new Renderer(document.createElement('canvas'), { preserve: true });
  } catch {
    return;
  }
  const r = renderer;
  const w = src.width;
  const h = src.height;
  const img = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h);
  const an = analyze(img);
  const gray = toGray(img);
  r.resize(w, h);
  // loLuma/hiLuma 를 넘겨야 자동 레벨(ASCII·LEGO)이 본 화면과 같은 기준으로 동작한다
  r.setSource(src, w, h, {
    video: false,
    hasAlpha: an.hasAlpha,
    bgLuma: an.bgLuma,
    fgLuma: an.fgLuma,
    balance: an.balance,
    loLuma: an.loLuma,
    hiLuma: an.hiLuma,
  });
  const tracker = new Tracker();
  const out: Record<string, string> = {};
  let i = 0;

  const step = () => {
    if (my !== token) return;
    // 생성 도중 컨텍스트를 잃으면 빈 이미지를 저장하지 않고 중단한다(복구 시 엔진이 다시 생성한다)
    if (r.contextLost()) return;
    const spec = LOOKS[i];
    const doc = buildLook(spec);
    // 썸네일은 룩을 알아보기 위한 그림이라 계측선을 1px 아래로 가늘게 하지 않는다
    doc.hud.lineWidth = Math.max(doc.hud.lineWidth, 1080 / h);
    const cells = buildCells(an, doc.stretch, w / h);
    let tracks = tracker.visible(0);
    if (doc.pipeline.some(needsTracking)) {
      const hud = trackingParams(doc, an);
      tracker.reset();
      tracker.prime(tracker.detect(gray, w, h, { ...hud, minArea: Math.max(hud.minArea, 0.6) }));
      tracks = tracker.visible(doc.hud.maxBlobs);
    }
    r.clearHistory();
    try {
      r.render({
      doc,
      time: 1.3,
      loop: 0.21,
      bass: 0.6,
      treble: 0.4,
      reactGlow: 0.25,
      reactStretch: 1,
      reactHud: 0.2,
      cells,
      cellsVersion: i + 1 + my * 1000,
      tracks,
      split: -1,
        liveStroke: null,
        signals: ZERO_SIGNALS,
      });
      if (r.contextLost()) return;
      out[spec.id] = r.canvas.toDataURL('image/jpeg', 0.82);
    } catch (e) {
      console.error('[FRACT] thumbnail failed:', spec.id, e);
    }
    i++;
    // 몇 장씩 묶어 스토어에 반영(리렌더 횟수 최소화)
    if (i % 5 === 0 || i === LOOKS.length) useStore.getState().ui({ thumbs: { ...out } });
    if (i < LOOKS.length) window.setTimeout(step, 24);
  };
  window.setTimeout(step, 60);
}
