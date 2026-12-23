import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // `npm run dev:api` serves the Python API on 8787.
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
})
