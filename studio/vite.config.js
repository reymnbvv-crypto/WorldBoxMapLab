import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  base: './',
  define: { __STUDIO_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', rollupOptions: { output: {
    manualChunks(id) {
      if (id.includes('/generated/engine.js')) return 'engine'
      if (id.includes('/generated/browser.js')) return 'resources'
      if (id.includes('/generated/importer.')) return 'importer'
      if (id.includes('/node_modules/')) return 'vendor'
    },
  } } },
})
