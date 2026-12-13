
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Front-end-only deployments (Vercel has no API): never call /api. Override with VITE_NO_BACKEND=false.
const noBackend = process.env.VITE_NO_BACKEND ?? (process.env.VERCEL ? 'true' : 'false')

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { 'import.meta.env.VITE_NO_BACKEND': JSON.stringify(noBackend) },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5080',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (
            id.includes('node_modules/recharts') ||
            id.includes('node_modules/d3-')
          ) return 'charts'

          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/scheduler')
          ) return 'react'

          if (id.includes('node_modules')) return 'vendor'
        },
      },
    },
  },
})
