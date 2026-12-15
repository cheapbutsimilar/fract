import { T } from '../state/i18n';
import { mediaIds } from '../state/media';
import { allNodes, outputNodes } from '../state/graph';
import { useLibrary, mediaFile, type SavedMedia } from '../state/library';
import { useStore } from '../state/store';
import type { Doc } from '../state/types';
import { makeTexture, type GL } from './gl';

type Media = HTMLVideoElement | HTMLImageElement;
interface Layer {
  item: SavedMedia;
  ready: Promise<void>;
  media?: Media;
  url?: string;
  error?: boolean;
  frame?: number;
  callback?: number;
}
const layers = new Map<string, Layer>();

function release(layer: Layer) {
  if (layer.media instanceof HTMLVideoElement) {
    if (layer.callback !== undefined) layer.media.cancelVideoFrameCallback(layer.callback);
    layer.media.pause();
    layer.media.removeAttribute('src');
    layer.media.load();
  }
  if (layer.url) URL.revokeObjectURL(layer.url);
}

async function load(layer: Layer) {
  const { item } = layer;
  const file = await mediaFile(item);
  if (layers.get(item.id) !== layer) return;
  const url = layer.url = URL.createObjectURL(file);
  if (item.mime.startsWith('video/')) {
    const video = document.createElement('video');
    video.muted = video.loop = video.playsInline = true;
    video.preload = 'auto';
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = reject;
      video.src = url;
    });
    if (layers.get(item.id) !== layer) return;
    layer.media = video;
    // 재생 중에는 디코더가 실제로 새 프레임을 내놓았을 때만 텍스처를 갱신한다.
    if ('requestVideoFrameCallback' in video) {
      const next: VideoFrameRequestCallback = (_, info) => {
        layer.frame = info.mediaTime;
        layer.callback = video.requestVideoFrameCallback(next);
      };
      layer.callback = video.requestVideoFrameCallback(next);
    }
  } else {
    const image = new Image();
    image.src = url;
    await image.decode();
    layer.media = image;
  }
}

// 문서에는 라이브러리 ID만 저장한다. 복제·마커·다른 렌더러가 디코더 하나를 공유한다.
export function startLayers() {
  // Limit concurrent downloads and decodes when a long sequence is inserted.
  const lanes = Array.from({ length: 4 }, () => Promise.resolve());
  let index = 0;
  const sync = () => {
    const { doc } = useStore.getState();
    const ids = new Set<string>();
    for (const d of [doc, ...doc.markers.map((m) => m.look)]) {
      for (const n of allNodes(d)) {
        for (const id of mediaIds(n.shader)) ids.add(id);
      }
    }
    const items = new Map(useLibrary.getState().items.map(i => [i.id, i]));
    for (const [id, layer] of layers) {
      if (ids.has(id) && items.has(id)) continue;
      release(layer);
      layers.delete(id);
    }
    for (const id of ids) {
      if (layers.has(id)) continue;
      const item = items.get(id);
      if (item?.kind !== 'media' || !/^(image|video)\//.test(item.mime)) continue;
      const layer: Layer = { item, ready: Promise.resolve() };
      layers.set(id, layer);
      const slot = index++ % lanes.length;
      layer.ready = lanes[slot] = lanes[slot].then(() => {
        if (layers.get(id) === layer) return load(layer);
      }).catch(() => {
        layer.error = true;
        if (layers.get(id) === layer) useStore.getState().notify('Overlay unavailable · ' + item.name);
      });
    }
  };
  sync();
  const unDoc = useStore.subscribe((s, prev) => { if (s.doc !== prev.doc) sync(); });
  const unLibrary = useLibrary.subscribe((s, prev) => { if (s.items !== prev.items) sync(); });
  return () => {
    unDoc();
    unLibrary();
    layers.forEach(release);
    layers.clear();
  };
}

// 문서가 바뀔 때만 활성 레이어를 계산한다. 마커 밖 영상과 숨은 분기는 재생하지 않는다.
const activeIds = new WeakMap<Doc, { main: Set<string>; graph: Set<string> }>();
function videoIds(doc: Doc) {
  let ids = activeIds.get(doc);
  if (!ids) {
    const collect = (nodes: Doc['pipeline']) => {
      const found = new Set<string>();
      for (const { enabled, shader } of nodes) {
        if (enabled && shader?.kind === 'overlay' && shader.mediaId) found.add(shader.mediaId);
      }
      return found;
    };
    ids = { main: collect(outputNodes(doc)), graph: collect(allNodes(doc)) };
    activeIds.set(doc, ids);
  }
  return ids;
}

export function syncLayerVideos(time: number, playing: boolean, doc?: Doc, previews?: Doc) {
  if (!layers.size) return;
  const main = doc && videoIds(doc).main;
  const graph = previews && videoIds(previews).graph;
  for (const [id, { media }] of layers) {
    if (!(media instanceof HTMLVideoElement) || !media.duration) continue;
    if (!main?.has(id) && !graph?.has(id)) {
      if (!media.paused) media.pause();
      continue;
    }
    if (!playing && !media.paused) media.pause();
    const target = time % media.duration;
    if (!media.seeking && Math.abs(media.currentTime - target) > (playing ? 0.08 : 0.001)) media.currentTime = target;
    if (playing && media.paused) void media.play().catch(() => {});
  }
}

export async function exportLayers(doc: Doc) {
  const videos = new Set<HTMLVideoElement>();
  for (const n of outputNodes(doc)) {
    if (!n.enabled) continue;
    for (const id of mediaIds(n.shader)) {
      const layer = layers.get(id);
      await layer?.ready;
      if (!layer?.media || layer.error) throw new Error('Overlay unavailable · ' + (layer?.item.name ?? id));
      if (layer.media instanceof HTMLVideoElement) {
        if (n.shader?.kind === 'gen-particles') throw new Error(T('실루엣용 정지 이미지를 선택하세요'));
        videos.add(layer.media);
      }
    }
  }
  return videos;
}

/** Silhouettes use the same decoder and export readiness barrier as overlays. */
export function layerImage(id?: string) {
  const image = id && layers.get(id)?.media;
  return image instanceof HTMLImageElement ? image : undefined;
}

export class LayerTextures {
  private entries = new Map<string, { tex: WebGLTexture; media: Media; time: number; id: string; used: boolean }>();
  constructor(private gl: GL) {}

  // An image sequence reuses one GPU slot per node, even for hundreds of frames.
  get(id: string, slot = id) {
    const layer = layers.get(id);
    const media = layer?.media;
    if (!media) return;
    const video = media instanceof HTMLVideoElement;
    const gl = this.gl;
    let entry = this.entries.get(slot);
    if (video && (media.readyState < 2 || media.seeking) && !entry) return;
    if (!entry) {
      entry = { tex: makeTexture(gl), media, time: -1, id, used: true };
      this.entries.set(slot, entry);
    }
    // 일시정지·내보내기의 정밀 시크는 화면 표시 콜백을 기다리지 않는다.
    const time = video ? (media.paused ? media.currentTime : layer.frame ?? media.currentTime) : 0;
    if ((entry.media !== media || entry.time !== time) && (!video || (media.readyState >= 2 && !media.seeking))) {
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media);
      entry.media = media;
      entry.time = time;
    }
    entry.used = true;
    entry.id = id;
    const aspect = video ? media.videoWidth / media.videoHeight : media.naturalWidth / media.naturalHeight;
    return { tex: entry.tex, aspect };
  }

  finish() {
    for (const [id, entry] of this.entries) {
      if (entry.used && layers.get(entry.id)?.media === entry.media) {
        entry.used = false;
        continue;
      }
      this.gl.deleteTexture(entry.tex);
      this.entries.delete(id);
    }
  }
}
