import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5273,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:5280', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:5280', ws: true, changeOrigin: true },
    },
  },
})
