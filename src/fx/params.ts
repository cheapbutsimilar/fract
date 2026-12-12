// 이펙트 파라미터 정의 타입·헬퍼 (코어 shaderDefs 와 확장 src/fx/* 공용 — 런타임 순환 import 방지용으로 분리)
import type { ShaderKind } from '../state/types';
import type { FxSource } from '../engine/glsl';

export interface PDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  unit?: string;
  /** 있으면 슬라이더 대신 셀렉트 (값 = 인덱스) */
  options?: string[];
  /** 있으면 슬라이더 대신 스위치 (0/1) */
  toggle?: boolean;
}

export interface CDef {
  key: string;
  label: string;
  def: string;
}

/** 노드 추가 메뉴·LOOKS 필터에서 쓰는 이펙트 카테고리 */
export type FxCat = 'light' | 'color' | 'print' | 'distort' | 'time' | 'material' | 'composite';

export const FX_CAT_LABEL: Record<FxCat, string> = {
  light: 'Light · Glow',
  color: 'Color · Tone',
  print: 'Print · Glyph',
  distort: 'Distort · Lens',
  time: 'Time · Feedback',
  material: 'Material · Surface',
  composite: 'Composite',
};

export interface ShaderDef {
  kind: ShaderKind;
  label: string;
  blurb: string;
  cat: FxCat;
  params: PDef[];
  colors: CDef[];
}

/** 확장 이펙트 모듈: 파라미터 정의 + GLSL */
export interface FxModule {
  def: ShaderDef;
  source: FxSource;
}

export const f = (key: string, label: string, min: number, max: number, def: number, step = 0.01, unit?: string): PDef => ({
  key,
  label,
  min,
  max,
  step,
  def,
  unit,
});

export const sel = (key: string, label: string, options: string[], def = 0): PDef => ({
  key,
  label,
  min: 0,
  max: options.length - 1,
  step: 1,
  def,
  options,
});

export const col = (key: string, label: string, def: string): CDef => ({ key, label, def });

/** 0/1 스위치 파라미터 (Inspector·Flow Options 에서 Switch 로 그려진다) */
export const tog = (key: string, label: string, def = 0): PDef => ({ key, label, min: 0, max: 1, step: 1, def, toggle: true });
