import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || '127.0.0.1',
    proxy: {
      '/ggg-cdn': {
        target: 'https://web.poecdn.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ggg-cdn/, ''),
      },
      '/github-tree': {
        target: 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/github-tree/, ''),
      },
    },
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2022',
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/@tauri-apps')) {
            return 'vendor-tauri';
          }
          if (id.includes('packages/shared/dist/data/items-catalog') || id.includes('items-catalog.json')) {
            return 'shared-catalog';
          }
        },
      },
    },
  },
});
