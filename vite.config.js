import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  build: { chunkSizeWarningLimit: 1400 },
  test: { include: ["src/**/*.test.{js,jsx}"], environment: "node" },
  plugins: [react()],
})
