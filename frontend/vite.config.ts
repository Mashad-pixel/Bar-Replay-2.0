import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react')) return 'vendor-react';
            return 'vendor';
          }
          if (id.includes('/src/features/halo/')) return 'feature-halo';
          if (
            id.includes('/src/components/voice/') ||
            id.includes('/src/hooks/useVoiceOrb') ||
            id.includes('/src/lib/voiceAssistant') ||
            id.includes('/src/lib/orb-voices') ||
            id.includes('/src/components/ui/')
          ) {
            return 'feature-orb';
          }
          if (id.includes('/src/features/workspace/')) return 'feature-workspace';
          if (id.includes('/src/features/backtest/')) return 'feature-backtest';
          return undefined;
        },
      },
    },
  },
});
