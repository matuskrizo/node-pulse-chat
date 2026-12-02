import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': 'http://localhost:3001',
      // ws: true → proxy presmeruje aj WebSocket "upgrade" požiadavky, nielen bežné HTTP.
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
});
