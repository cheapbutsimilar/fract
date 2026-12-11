// Bayer / Floyd Dither — TODO: 구현 전 자리표시(통과 셰이더)
import { FX } from '../engine/glsl';
import type { FxModule } from './params';

export const dither: FxModule = {
  def: { kind: 'dither', label: 'Bayer / Floyd Dither', blurb: '', cat: 'print', params: [], colors: [] },
  source: {
    main: `${FX}
void main() { o = vec4(texture(u_tex, v_uv).rgb, 1.0); }`,
  },
};
