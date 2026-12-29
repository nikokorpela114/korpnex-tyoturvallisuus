import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// Offline-tuki: listaa buildin kaikki tiedostot (JS/CSS-paketit, myös PDF- ja
// Excel-kirjastot) sekä public-kansion tiedostot tiedostoon /precache.json.
// Service worker (public/sw.js) lataa ne puhelimeen heti asennuksessa, joten
// sovellus aukeaa ilman verkkoa, vaikka jotain osaa ei olisi vielä käytetty.
function precacheList() {
  return {
    name: 'korpnex-precache-list',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).map(f => '/' + f)
      const pub = path.resolve(__dirname, 'public')
      const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
        const full = path.join(dir, d.name)
        return d.isDirectory() ? walk(full) : ['/' + path.relative(pub, full).split(path.sep).join('/')]
      })
      const publicFiles = fs.existsSync(pub) ? walk(pub).filter(f => f !== '/sw.js') : []
      const list = [...new Set([...files, ...publicFiles])].filter(f => f !== '/index.html').sort()
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify({ files: list }) })
    },
  }
}

export default defineConfig({
  plugins: [react(), precacheList()],
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0
  }
})
