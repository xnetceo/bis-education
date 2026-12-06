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
        manualChunks: {
          vendor: ['react', 'react-dom', 'lucide-react', 'socket.io-client', '@supabase/supabase-js'],
          ui: ['emoji-picker-react'],
        },
      },
    },
  },
});
