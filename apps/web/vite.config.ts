import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const API_URL = 'http://localhost:3000'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  // engine/ai/worker.ts is a module worker: MediaPipe loads its WASM loader with import().
  worker: { format: 'es' },
  server: {
    // The browser sees one origin for web and API, so cookies work without CORS setup.
    proxy: {
      '/rpc': API_URL,
      '/api': API_URL,
      '/ws': { target: API_URL, ws: true },
    },
  },
})
