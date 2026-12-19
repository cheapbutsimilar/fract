import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Bridge } from '../bridge/ws.js';
import { BridgeError } from '../bridge/session.js';
import { TOOL_METHODS } from '../protocol.js';
import { inputs } from '../schemas.js';

const descriptions: Record<keyof typeof TOOL_METHODS, string> = {
  fract_get_state: 'Read source, chains, playback and modulation. Use verbose for values and nodeId to inspect one node.',
  fract_list_looks: 'Find built-in looks by category or search text.',
  fract_set_procedural_source: 'Select media, ascii3d or hypnotic as the base source. Set duration, locks and mode-specific params from fract://catalog. Preserves the effect stack.',
  fract_randomize_source: 'Shuffle the active procedural source respecting locks. Use remix to vary only motion and shape.',
  fract_load_sample: 'Load a sample file or zero-based index, optionally applying a built-in look.',
  fract_apply_look: 'Replace the main chain with a built-in look by ID.',
  fract_add_branch: 'Create an empty parallel branch. Pass the returned branchId as chain to fract_add_node.',
  fract_add_node: 'Insert a node in main or a branch after a node ID (source for first). Defaults to the end.',
  fract_remove_node: 'Remove a node and its wires. Removing the last node deletes its branch. Main core layers are disabled.',
  fract_reorder_node: 'Move a node to a zero-based index within its chain.',
  fract_toggle_node: 'Enable or disable a node. Omit enabled to toggle.',
  fract_duplicate_node: 'Clone a node and its modulation wires immediately after the original.',
  fract_set_node_mix: 'Set shader mix from 0 to 1.',
  fract_set_branch_blend: 'Composite a branch onto main. Use opacity 0 to disable.',
  fract_auto_arrange: 'Reset manual Flow positions while keeping the viewport.',
  fract_auto_arrange_flow: 'Reset manual Flow positions while keeping the viewport.',
  fract_set_flow_preview_mode: 'Set the Flow output preview mode without switching tabs.',
  fract_list_shader_catalog: 'Read exact shader, mask, Grid Stretch, TrackingHUD and Typography schemas. Optionally filter by shader kind.',
  fract_set_param: 'Set one parameter, color, kind, mix or enabled flag. Slider values are clamped.',
  fract_set_shader_params: 'Apply a batch of sliders, mix and #rrggbb colors in one undo step. See fract://catalog.',
  fract_set_grid_stretch: 'Read Grid Stretch with no arguments or update quadtree paths, stretch settings and enabled state.',
  fract_set_tracking_hud: 'Read TrackingHUD with no arguments or update detection, boxes, lines, labels and enabled state.',
  fract_set_typography: 'Read Typography with no arguments or update words, grid, colors, bars and enabled state.',
  fract_connect_signal: 'Connect an audio, tracking or LFO signal to a numeric node parameter.',
  fract_set_lfo: 'Update oscillator waveform, frequency in Hz and normalized phase.',
  fract_list_modulators: 'Read modulation wire IDs, sources, targets and amounts.',
  fract_add_modulator: 'Bind a signal to a numeric parameter or mix. Reusing the same binding updates its amount.',
  fract_remove_modulator: 'Remove a modulation wire by modId.',
  fract_seek: 'Seek to a time in seconds.',
  fract_play_pause: 'Set playback or omit playing to toggle.',
  fract_set_still_duration: 'Set still duration to 0.5–180 seconds or match_audio.',
  fract_list_look_markers: 'List marker names and times in seconds.',
  fract_add_look_marker: 'Snapshot the current document or a built-in look at a time in seconds (default playhead). Replaces the same time.',
  fract_remove_look_marker: 'Remove the marker at the exact listed time in seconds.',
  fract_set_mask: 'Set a shader mask. Brush requires shape and normalized x,y pairs. Subject requires a still image.',
  fract_set_mask_params: 'Update fx parameters of a shader mask without changing its mode.',
  fract_invert_mask: 'Toggle or explicitly set mask inversion.',
  fract_add_pen_stroke: 'Append a normalized flat x,y path, optionally setting global pen width.',
  fract_clear_pen_strokes: 'Clear the document pen paths.',
  fract_render_still: 'Return a rendered image of the current frame at source-relative scale. Reduce scale if the image is too large.',
  fract_render_look_comparison: 'Compare 1–4 built-in look IDs or labeled recipes on the same frame as a 2×2 image. Leaves history unchanged.',
  fract_apply_look_recipe: 'Build the main chain in one undo step. Give shaders local IDs for modulators. Include core layers by name or supply their settings to append them.',
  fract_save_my_look: 'Save a new My Look with a thumbnail in the active library, including account sync when enabled.',
  fract_export_document_json: 'Return a versioned JSON string with graph, markers and still duration, excluding source media.',
  fract_import_document_json: 'Restore the JSON string from fract_export_document_json in one undo step.',
  fract_undo: 'Undo one document edit.',
  fract_redo: 'Redo one document edit.',
};

const image = z.object({
  type: z.literal('image'), mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.base64().min(4),
});

export async function invoke(bridge: Bridge, method: keyof typeof inputs, params: unknown) {
  if (!bridge.session?.alive) {
    throw new BridgeError('BRIDGE_DISCONNECTED', 'Open the pairing URL from fract-mcp and press Connect in the FRACT MCP tab.');
  }
  const slow = method.startsWith('render.') || method === 'look.save' || method === 'source.loadSample';
  return bridge.session.call(method, params, slow ? 45_000 : undefined);
}

export function registerFractTools(server: McpServer, bridge: Bridge): void {
  for (const [name, method] of Object.entries(TOOL_METHODS)) {
    const inputSchema: z.ZodObject = inputs[method];
    server.registerTool(name, {
      title: name.slice(6).replaceAll('_', ' '),
      description: 'FRACT · ' + descriptions[name as keyof typeof TOOL_METHODS],
      inputSchema,
    }, async (args): Promise<CallToolResult> => {
      try {
        const result = await invoke(bridge, method, args);
        if (method.startsWith('render.')) return { content: [image.parse(result)] };
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (e) {
        const code = e instanceof BridgeError ? e.code : 'BRIDGE_ERROR';
        const message = e instanceof Error ? e.message : String(e);
        return { isError: true, content: [{ type: 'text', text: JSON.stringify({ ok: false, code, message }) }] };
      }
    });
  }
}
