// 노드 추가 메뉴·퀵 추가 팝업이 함께 쓰는 노드 카탈로그 (레이어 3종 + 모든 셰이더, 카테고리별)
import type { NewNodeSpec } from '../../state/graph';
import { T, getLang } from '../../state/i18n';
import { FX_CAT_LABEL, SHADER_DEFS, SHADER_ORDER, type FxCat } from '../../state/shaderDefs';
import type { NodeType } from '../../state/types';

export const NODE_LABEL: Record<NodeType, string> = {
  stretch: 'Grid Stretch',
  typo: 'Swiss Typo',
  hud: 'TrackingHUD',
  shader: 'Signature Shader',
};

export interface CatalogEntry {
  key: string;
  label: string;
  blurb: string;
  spec: NewNodeSpec;
  /** 검색용 소문자 문자열 */
  haystack: string;
}

export interface CatalogGroup {
  id: string;
  label: string;
  entries: CatalogEntry[];
}

const LAYER_BLURB = {
  stretch: '쿼드트리 셀 단위 픽셀 스트레치',
  typo: '스위스 타이포 와이어프레임·단어·바',
  hud: '움직임·밝기 추적 HUD — Motion / Track X·Y 신호 출력',
} as const;

const LAYER_KEYS = {
  stretch: 'grid stretch quadtree pixel 그리드 스트레치 픽셀',
  typo: 'swiss typo type wireframe words 타이포 글자',
  hud: 'tracking hud track motion blob 트래킹 추적 모션',
} as const;

const CAT_ORDER: FxCat[] = ['light', 'color', 'print', 'distort', 'time', 'material', 'composite'];

function build(): CatalogGroup[] {
  const layers: CatalogGroup = {
    id: 'layers',
    label: 'Layers',
    entries: (['stretch', 'typo', 'hud'] as const).map((t) => ({
      key: t,
      label: NODE_LABEL[t],
      blurb: T(LAYER_BLURB[t]),
      spec: { type: t },
      haystack: `${NODE_LABEL[t]} ${LAYER_KEYS[t]} layers`.toLowerCase(),
    })),
  };
  const byCat = new Map<FxCat, CatalogEntry[]>();
  for (const k of SHADER_ORDER) {
    const def = SHADER_DEFS[k];
    const cat = def.cat ?? 'composite';
    const list = byCat.get(cat) ?? [];
    list.push({
      key: `sh:${k}`,
      label: def.label,
      blurb: T(def.blurb),
      spec: { type: 'shader', kind: k },
      haystack: `${def.label} ${k} ${def.blurb} ${FX_CAT_LABEL[cat]}`.toLowerCase(),
    });
    byCat.set(cat, list);
  }
  const fx = CAT_ORDER.filter((c) => byCat.has(c)).map((c) => ({ id: c, label: FX_CAT_LABEL[c], entries: byCat.get(c)! }));
  return [layers, ...fx];
}

let cache: CatalogGroup[] | null = null;
let cacheLang: string | null = null;
export function catalog(): CatalogGroup[] {
  // 언어가 바뀌면 설명문을 다시 만든다(검색용 haystack 은 한국어 원문을 그대로 둔다)
  if (!cache || cacheLang !== getLang()) {
    cache = build();
    cacheLang = getLang();
  }
  return cache;
}

/** 검색어로 거른 카탈로그 (빈 그룹 제외) */
export function searchCatalog(q: string): CatalogGroup[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return catalog();
  // haystack 에는 한국어 원문 설명도 들어 있어 한국어로 검색해도 걸린다
  return catalog()
    .map((g) => ({ ...g, entries: g.entries.filter((e) => words.every((w) => e.haystack.includes(w) || g.label.toLowerCase().includes(w))) }))
    .filter((g) => g.entries.length > 0);
}

export const NODE_MIME = 'application/x-fract-node';

export function paletteSpec(key: string) {
  return catalog().flatMap((group) => group.entries).find((entry) => entry.key === key)?.spec;
}
