import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' 로 두어 GitHub Pages(서브 경로)와 Vercel(루트) 모두에서 그대로 동작한다.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  base: './',
  // 핸드셰이크·Console 표기용 앱 버전(빌드 시 주입)
  define: { __FRACT_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), tailwindcss()],
  // The MCP schemas also run in the tab. Use the app’s Zod even when the CLI is installed locally.
  resolve: { dedupe: ['zod'] },
  // 첫 AI 워커 요청으로 개발 서버가 페이지 전체를 다시 로드하지 않게 한다.
  optimizeDeps: { include: ['onnxruntime-web/wasm', 'zod'] },
  build: { target: 'es2022', sourcemap: false },
  server: { port: 5183, strictPort: true },
});
