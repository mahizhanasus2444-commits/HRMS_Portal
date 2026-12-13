
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
