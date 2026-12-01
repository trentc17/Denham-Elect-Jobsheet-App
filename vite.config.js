import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

// Emits /precache-manifest.json listing every built file so the service
// worker can store the whole app on first visit (needed to open it on site
// with no signal).
function precacheManifest() {
  return {
    name: 'precache-manifest',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(f => /\.(js|css)$/.test(f)).map(f => `/${f}`)
      this.emitFile({ type: 'asset', fileName: 'precache-manifest.json', source: JSON.stringify(files) })
    },
  }
}

// `vite preview` serves the same security headers as production (vercel.json /
// netlify.toml), with the local Supabase allowed, so they can be tested.
function previewHeaders() {
  const h = JSON.parse(readFileSync(new URL('./security-headers.json', import.meta.url), 'utf8'))
  const local = 'http://127.0.0.1:54321 ws://127.0.0.1:54321'
  h['Content-Security-Policy'] = h['Content-Security-Policy']
    .replace('connect-src ', `connect-src ${local} `)
    .replace('img-src ', 'img-src http://127.0.0.1:54321 ')
  delete h['Strict-Transport-Security']
  return h
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), precacheManifest()],
  build: { chunkSizeWarningLimit: 1400 },
  preview: { headers: previewHeaders() },
  test: { include: ['src/**/*.test.{js,jsx}'], environment: 'node' },
  // Automatic JSX runtime for unit tests (Vitest bundles its own Vite).
  oxc: { jsx: { runtime: 'automatic' } },
  esbuild: { jsx: 'automatic' },
})
