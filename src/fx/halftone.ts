// Halftone / Dot Matrix — TODO: 구현 전 자리표시(통과 셰이더)
import { FX } from '../engine/glsl';
import type { FxModule } from './params';

export const halftone: FxModule = {
  def: { kind: 'halftone', label: 'Halftone / Dot Matrix', blurb: '', cat: 'print', params: [], colors: [] },
  source: {
    main: `${FX}
void main() { o = vec4(texture(u_tex, v_uv).rgb, 1.0); }`,
  },
};
