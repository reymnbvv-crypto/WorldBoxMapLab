import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  base: './',
  define: { __STUDIO_VERSION__: JSON.stringify(pkg.version) },
  // 生成、自然化、智慧選取與地理連動都使用模組 Worker。讓同一版引擎只下載一次。
  worker: { format: 'es', rollupOptions: { output: {
    manualChunks(id) {
      if (id.includes('/generated/engine.js')) return 'engine'
    },
  } } },
  build: { target: 'es2022', rollupOptions: { output: {
    manualChunks(id) {
      if (id.includes('/generated/engine.js')) return 'engine'
      if (id.includes('/generated/browser.js')) return 'resources'
      if (id.includes('/generated/importer.')) return 'importer'
      if (id.includes('/node_modules/')) return 'vendor'
    },
  } } },
})
