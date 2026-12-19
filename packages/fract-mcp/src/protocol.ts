// FRACT 브릿지 프로토콜 v1 — 브라우저(src/mcp/protocol.ts)와 같은 구조.
// 저장소를 공유하지 않고 복사본을 두되 PROTOCOL_VERSION 으로 어긋남을 감지한다.
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
export const BRIDGE_SUBPROTOCOL = 'fract-bridge.v1';
export const BRIDGE_PATH = '/bridge';
export const DEFAULT_PORT = 7317;
export const SERVER_VERSION = '0.4.0';

export const CLOSE = {
  token: 4401,
  origin: 4403,
  busy: 4409,
  protocol: 4426,
} as const;

export const hello = z.object({
  type: z.literal('hello'),
  token: z.string().min(8).max(256),
  app: z.string().max(32).optional(),
  protocol: z.number().int().optional(),
  docV: z.number().optional(),
  lang: z.string().max(8).optional(),
  viewport: z.object({ w: z.number(), h: z.number() }).optional(),
});

export const responseSchema = z.union([
  z.object({ id: z.number().int(), ok: z.literal(true), result: z.unknown() }),
  z.object({
    id: z.number().int(),
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

export const eventSchema = z.object({
  type: z.literal('event'),
  event: z.string(),
  data: z.unknown().optional(),
});

export type Hello = z.infer<typeof hello>;
export type RpcResponse = z.infer<typeof responseSchema>;

/** MCP 도구 이름 → 브리지 메서드 */
export const TOOL_METHODS = {
  fract_get_state: 'state.get',
  fract_list_looks: 'looks.list',
  fract_load_sample: 'source.loadSample',
  fract_set_procedural_source: 'set_procedural_source',
  fract_randomize_source: 'randomize_source',
  fract_apply_look: 'look.apply',
  fract_add_branch: 'flow.addBranch',
  fract_add_node: 'flow.addNode',
  fract_remove_node: 'flow.removeNode',
  fract_reorder_node: 'flow.reorderNode',
  fract_toggle_node: 'flow.toggleNode',
  fract_duplicate_node: 'flow.duplicateNode',
  fract_set_node_mix: 'flow.setNodeMix',
  fract_set_branch_blend: 'flow.setBranchBlend',
  fract_auto_arrange: 'flow.autoArrange',
  fract_auto_arrange_flow: 'flow.autoArrange',
  fract_set_flow_preview_mode: 'flow.setPreviewMode',
  fract_list_shader_catalog: 'shader.catalog',
  fract_set_param: 'shader.setParam',
  fract_set_shader_params: 'shader.setParams',
  fract_set_grid_stretch: 'stretch.set',
  fract_set_tracking_hud: 'hud.set',
  fract_set_typography: 'typo.set',
  fract_connect_signal: 'signal.connect',
  fract_set_lfo: 'lfo.set',
  fract_list_modulators: 'mod.list',
  fract_add_modulator: 'mod.add',
  fract_remove_modulator: 'mod.remove',
  fract_seek: 'timeline.seek',
  fract_play_pause: 'timeline.playPause',
  fract_set_still_duration: 'timeline.setStillDuration',
  fract_list_look_markers: 'marker.list',
  fract_add_look_marker: 'marker.add',
  fract_remove_look_marker: 'marker.remove',
  fract_set_mask: 'mask.set',
  fract_set_mask_params: 'mask.setParams',
  fract_invert_mask: 'mask.invert',
  fract_add_pen_stroke: 'pen.addStroke',
  fract_clear_pen_strokes: 'pen.clear',
  fract_render_still: 'render.still',
  fract_render_look_comparison: 'render.lookComparison',
  fract_apply_look_recipe: 'look.applyRecipe',
  fract_save_my_look: 'look.save',
  fract_export_document_json: 'document.export',
  fract_import_document_json: 'document.import',
  fract_undo: 'history.undo',
  fract_redo: 'history.redo',
} as const;

export interface ReadyInfo {
  session: string;
  server: string;
  capabilities: string[];
  app?: string;
}
