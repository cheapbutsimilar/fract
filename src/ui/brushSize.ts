// 그리기 도구의 브러시 크기 — 펜(림라이트) 두께와 Effect Mask 브러시 크기를 한 곳에서 다룬다.
// 키보드 `[` `]`, Alt+우클릭 좌우 드래그, 각 편집 UI 의 슬라이더가 모두 이 모듈을 쓴다.
import { locate } from '../state/graph';
import { useStore } from '../state/store';

export interface BrushTarget {
  kind: 'mask' | 'pen';
  /** 마스크 브러시일 때 대상 노드 */
  nodeId?: string;
  value: number;
  min: number;
  max: number;
  /** 슬라이더 step */
  step: number;
  label: string;
}

const MASK_MIN = 0.01;
const MASK_MAX = 0.5;
const PEN_MIN = 1;
const PEN_MAX = 30;

/** 편집 화면이 자기 도구를 알려 준다(마스크 모달의 Pen 탭 등) */
let activeKind: 'mask' | 'pen' | null = null;
export function setActiveBrushKind(kind: 'mask' | 'pen' | null): void {
  activeKind = kind;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const maskTarget = (nodeId: string, value: number): BrushTarget => ({
  kind: 'mask',
  nodeId,
  value: clamp(value, MASK_MIN, MASK_MAX),
  min: MASK_MIN,
  max: MASK_MAX,
  step: 0.005,
  label: '브러시 크기',
});

const penTarget = (value: number): BrushTarget => ({
  kind: 'pen',
  value: clamp(value, PEN_MIN, PEN_MAX),
  min: PEN_MIN,
  max: PEN_MAX,
  step: 1,
  label: '펜 두께',
});

/** 지금 조절해야 할 브러시 — 마스크 편집 모달 > 펜 툴 > 선택된 브러시 마스크 > 펜 */
export function currentBrush(): BrushTarget {
  const s = useStore.getState();
  const edited = s.maskEdit ? locate(s.doc, s.maskEdit)?.node : null;
  if (edited?.shader && activeKind !== 'pen') return maskTarget(edited.id, edited.shader.p.fxBrush ?? 0.1);
  if (activeKind === 'pen' || s.tool === 'pen') return penTarget(s.doc.pen.width);
  const selected = (s.shaderSel ? locate(s.doc, s.shaderSel)?.node : null) ?? null;
  const brushNode =
    selected?.shader?.p.fxMask === 4
      ? selected
      : s.doc.pipeline.find((n) => n.shader?.p.fxMask === 4 && n.shader?.p.fxShape === 2) ?? null;
  if (brushNode?.shader) return maskTarget(brushNode.id, brushNode.shader.p.fxBrush ?? 0.1);
  return penTarget(s.doc.pen.width);
}

export function setBrushValue(target: BrushTarget, value: number, opts?: { silent?: boolean }): number {
  const v = clamp(value, target.min, target.max);
  const st = useStore.getState();
  if (target.kind === 'pen') {
    st.mutate((d) => ({ ...d, pen: { ...d.pen, width: v } }));
    if (!opts?.silent) st.notify(`펜 두께 ${Number(v.toFixed(1))}`);
  } else if (target.nodeId) {
    st.setShaderParam(target.nodeId, 'fxBrush', Number(v.toFixed(3)));
    if (!opts?.silent) st.notify(`브러시 크기 ${v.toFixed(2)}`);
  }
  return v;
}

/** `[` `]` — 마스크는 비율(×1.15), 펜은 1px 단위 */
export function stepBrush(dir: -1 | 1): number {
  const target = currentBrush();
  const next = target.kind === 'mask' ? target.value * (dir > 0 ? 1.15 : 1 / 1.15) : target.value + dir;
  return setBrushValue(target, next);
}

/** Alt+우클릭 좌우 드래그 — 시작값에서 dx 로 연속 조절 */
export function dragBrush(target: BrushTarget, start: number, dx: number): number {
  const next = target.kind === 'mask' ? start * Math.exp(dx / 240) : start + dx / 8;
  return setBrushValue(target, next, { silent: true });
}

/** 캔버스에 브러시 원을 그릴 때 쓰는 표시 지름(px) — 펜 두께는 1080 기준 px, 마스크는 화면 높이 비율 */
export function brushDiameter(target: BrushTarget, canvasHeight: number): number {
  if (target.kind === 'pen') return Math.max(2, (target.value * canvasHeight * 0.5) / 1080);
  return Math.max(2, target.value * canvasHeight);
}
