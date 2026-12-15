import { engines, type Args } from '../../packages/fract-mcp/src/schemas';
import { FX_CAT_LABEL, MASK, MASK_PARAMS, type PDef } from '../fx/params';
import { tr } from '../state/i18n';
import { defaultHud, defaultStretch, defaultTypo } from '../state/presets';
import { DEFAULT_EFFECT_MASK, defaultShader, SHADER_DEFS, SHADER_ORDER } from '../state/shaderDefs';

const english = (text: string) => tr(text, 'en');

const slider = ({ key, min, max, step, def, label, unit, options, toggle }: PDef) => ({
  key, min, max, step, default: def, description: english(label), unit, options: options?.map(english), toggle,
});

const defaults = { stretch: defaultStretch(), hud: defaultHud(), typo: defaultTypo() };
const labels = { stretch: 'Grid Stretch', hud: 'TrackingHUD', typo: 'Typography' };
const descriptions: Record<string, string> = {
  pinned: 'Quadtree cell paths to preserve (e.g. 0.1/2)', flipped: 'Cell paths to flip horizontally/vertically',
  split: 'Cell paths to subdivide', balance: 'Horizontal (0) to vertical (100) stretch',
  minArea: 'Minimum blob area as a percentage of the frame', showConf: 'Show confidence labels',
  smoothing: 'Tracking smoothing (higher follows more slowly)', wordList: 'One word per line',
  barColors: 'Palette of 1–4 #rrggbb colors', barMulti: 'Cycle through the bar palette',
};

function coreLayer(kind: keyof typeof engines) {
  const params = Object.entries(engines[kind].shape).map(([key, schema]) => {
    const value = Reflect.get(defaults[kind], key);
    const numeric = 'minValue' in schema;
    const integer = ['offset', 'strength', 'balance', 'seed', 'maxBlobs'].includes(key);
    const step = integer ? 1 : key === 'lineWidth' ? 0.1 : key === 'minArea' ? 0.05 : 0.01;
    return {
      key, default: value, description: descriptions[key] ?? key.replace(/[A-Z]/g, (s) => ' ' + s.toLowerCase()),
      type: Array.isArray(value) ? 'array' : String(value).startsWith('#') ? 'color' : typeof value,
      min: numeric ? schema.minValue : null, max: numeric ? schema.maxValue : null, step: numeric ? step : null,
      options: 'options' in schema ? schema.options : undefined,
    };
  });
  return { kind, label: labels[kind], params };
}

export function catalog({ kind }: Args<'shader.catalog'>) {
  const shaders = (kind ? [kind] : SHADER_ORDER).map((k) => {
    const def = SHADER_DEFS[k];
    return {
      kind: k, label: english(def.label), description: english(def.blurb), category: FX_CAT_LABEL[def.cat], categoryId: def.cat,
      mix: { key: 'mix', min: 0, max: 1, step: 0.01, default: defaultShader(k).mix, description: 'Effect mix' },
      params: [
        ...def.params.map(slider),
        ...(def.text ? [{ key: 'text', type: 'string', default: def.text.def, maxLength: 512,
          description: english(def.text.label), min: null, max: null, step: null }] : []),
        ...(k === 'gen-particles' ? [{ key: 'mediaId', type: 'string', default: '',
          description: 'Library image ID for SVG / alpha silhouette', min: null, max: null, step: null }] : []),
      ],
      colors: def.colors.map((c) => ({ key: c.key, type: 'color', default: c.def, description: english(c.label), min: null, max: null, step: null })),
      maskDefaults: DEFAULT_EFFECT_MASK[k] ?? { fxMask: MASK.off },
    };
  });
  return {
    ok: true, total: shaders.length, shaders,
    engines: [coreLayer('stretch'), coreLayer('hud'), coreLayer('typo')],
    mask: { modes: MASK, params: Object.values(MASK_PARAMS).map(slider) },
  };
}
