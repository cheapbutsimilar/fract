import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Bridge } from './bridge/ws.js';
import { SERVER_VERSION } from './protocol.js';
import { invoke, registerFractTools } from './tools/index.js';

const resources = {
  state: ['state.get', 'Current document, playback and modulation'],
  looks: ['looks.list', 'Built-in looks and their node chains'],
  catalog: ['shader.catalog', 'Shader, mask and core layer parameter definitions'],
} as const;

const prompts = {
  'fract/cinematic-grade': 'Design two restrained cinematic grades using exposure and grade. Compare the labeled recipes with fract_render_look_comparison. Preserve highlights and explain which grade suits the source.',
  'fract/audio-reactive': 'Design a rhythmic look with a named bloom node. Check for audio, then bind bass to mix and mid to a numeric bloom control with modest amounts. If audio is absent, use a slow Triangle LFO. Check bindings with fract_list_modulators.',
  'fract/cyberpunk-hud': 'Compose a cyberpunk look with a cool duotone, subtle bloom and a TrackingHUD layer with reticles, chamfer links and ID labels. Keep the subject legible and verify label placement.',
};

export function createMcpServer(bridge: Bridge): McpServer {
  const server = new McpServer(
    { name: 'fract', version: SERVER_VERSION },
    { instructions: 'Tools operate on the paired FRACT tab. Read fract://state and fract://catalog first. Use fract_apply_look_recipe for one undo step. On BRIDGE_DISCONNECTED ask the user to open the pairing URL and click Connect.' },
  );
  registerFractTools(server, bridge);
  for (const [name, [method, description]] of Object.entries(resources)) {
    const uri = 'fract://' + name;
    const mimeType = 'application/json';
    server.registerResource(name, uri, { description, mimeType }, async () => ({
      contents: [{ uri, mimeType, text: JSON.stringify(await invoke(bridge, method, {})) }],
    }));
  }
  for (const [name, description] of Object.entries(prompts)) {
    server.registerPrompt(name, { description }, () => ({
      messages: [{ role: 'user', content: {
        type: 'text',
        text: 'Inspect fract://state and fract://catalog. ' + description +
          ' Apply the selected recipe in one fract_apply_look_recipe call, inspect fract_render_still and describe the result.',
      } }],
    }));
  }
  return server;
}
