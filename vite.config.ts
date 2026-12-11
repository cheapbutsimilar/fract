import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' 로 두어 GitHub Pages(서브 경로)와 Vercel(루트) 모두에서 그대로 동작한다.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: { target: 'es2022', sourcemap: false },
  server: { port: 5183, strictPort: true },
});
