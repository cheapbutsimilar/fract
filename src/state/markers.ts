import type { Doc, LookMarker } from './types';

// 단일 트랙의 구간은 [at, 다음 at). 이진 탐색이라 시크·역재생·루프에 이전 상태가 필요 없다.
export function markerAt(markers: LookMarker[], time: number): LookMarker | undefined {
  let lo = 0,
    hi = markers.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (markers[mid].at <= time + 1e-9) lo = mid + 1;
    else hi = mid;
  }
  return markers[lo - 1];
}

export function lookAt(doc: Doc, time: number): Doc {
  return doc.markersEnabled ? (markerAt(doc.markers, time)?.look ?? doc) : doc;
}

/** 마커를 같은 이름·룩 그대로 새 시각으로 옮긴다(정렬 유지, 같은 시각의 다른 마커는 대체). */
export function moveMarker(doc: Doc, from: number, to: number, max = Number.POSITIVE_INFINITY): Doc {
  const idx = doc.markers.findIndex((m) => m.at === from);
  if (idx < 0 || !Number.isFinite(to)) return doc;
  const at = Math.max(0, Math.min(max, Math.round(to * 1000) / 1000));
  if (at === from) return doc;
  const moved = { ...doc.markers[idx], at };
  const rest = doc.markers.filter((m, i) => i !== idx && m.at !== at);
  return { ...doc, markers: [...rest, moved].sort((a, b) => a.at - b.at) };
}

export function putMarker(doc: Doc, time: number, name: string, look: Doc): Doc {
  const at = Math.round(time * 1000) / 1000;
  if (!Number.isFinite(at) || at < 0) return doc;
  const markers = doc.markers.filter((m) => m.at !== at);
  // Doc은 불변이다. 마커가 들어 있는 My Look을 써도 스냅샷은 중첩되지 않는다.
  markers.push({ at, name, look: { ...look, markers: [] } });
  return { ...doc, markersEnabled: true, markers: markers.sort((a, b) => a.at - b.at) };
}
