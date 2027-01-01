// 2.0 확장 이펙트 레지스트리. 새 이펙트는 src/fx/<kind>.ts 하나만 추가하고 여기 등록한다.
import type { ExtShaderKind } from '../state/types';
import type { FxModule } from './params';
import { exposure, levels, hueSat, grade } from './adjustments';
import { overlay, transform, blurGrain, feedback, displace } from './spatial';
import { ascii } from './ascii';
import { halftone } from './halftone';
import { dither } from './dither';
import { pixelsort } from './pixelsort';
import { mosh } from './mosh';
import { glass } from './glass';
import { chroma } from './chroma';
import { bloom } from './bloom';
import { blend } from './blend';
import { glitch } from './glitch';
import { duotone } from './duotone';
import { kaleido } from './kaleido';
import { sketch } from './sketch';
import { mosaic } from './mosaic';
import { lego } from './lego';
import { disco } from './disco';
import { magpie } from './magpie';
import { afterglow } from './afterglow';
import { slipstream } from './slipstream';
import { codeveil } from './codeveil';
import { opaline } from './opaline';
import { tremor } from './tremor';
import { risograph } from './risograph';
import { linocut } from './linocut';
import { slitscan } from './slitscan';
import { specimen } from './specimen';
import { pentone } from './pentone';

export const EXT_FX: Record<ExtShaderKind, FxModule> = {
  ascii,
  halftone,
  dither,
  pixelsort,
  mosh,
  glass,
  chroma,
  bloom,
  blend,
  glitch,
  duotone,
  kaleido,
  sketch,
  mosaic,
  lego,
  disco,
  exposure, levels, hueSat, grade, overlay, transform, blurGrain, feedback, displace,
  magpie, afterglow, slipstream, codeveil, opaline, tremor, risograph, linocut,
  slitscan, specimen, pentone,
};

export const EXT_ORDER = Object.keys(EXT_FX) as ExtShaderKind[];
