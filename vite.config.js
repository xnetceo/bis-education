import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const disableHmr = Boolean(
  process.env.AISTUDIO ||
  process.env.DISABLE_HMR === 'true' ||
  process.env.DISABLE_HMR === '1' ||
  process.env.K_SERVICE ||
  process.env.CONTROL_PLANE_PORT
);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    port: 3000,
    host: true,
    hmr: disableHmr ? false : true,
    ws: !disableHmr,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.html'),
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/pdfjs-dist/')) return 'pdf-engine';
          if (
            id.includes('/react-markdown/') ||
            id.includes('/remark-gfm/') ||
            id.includes('/remark-') ||
            id.includes('/rehype-') ||
            id.includes('/micromark') ||
            id.includes('/mdast-') ||
            id.includes('/hast-') ||
            id.includes('/unist-') ||
            id.includes('/unified/')
          ) {
            return 'markdown';
          }
          if (id.includes('/emoji-picker-react/')) return 'ui';
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/lucide-react/') ||
            id.includes('/socket.io-client/') ||
            id.includes('/@supabase/supabase-js/')
          ) {
            return 'vendor';
          }
          return undefined;
        },
      },
    },
  },
});
