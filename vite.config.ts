import { defineConfig, Plugin } from 'vite';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

/**
 * Writes the service worker that lets the game install to a home screen and play offline. It
 * precaches the page, the code, all art and the sound effects (about 10 MB); music is cached as it
 * plays, since a phone shouldn't fetch 25 MB of it up front.
 */
function offline(): Plugin {
  return {
    name: 'realmforge-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = new Set<string>(['./', 'manifest.webmanifest']);
      // The page is cached as './': the host redirects index.html there, and a redirect can't answer a navigation.
      for (const f of Object.keys(bundle)) if (f !== 'index.html') files.add(f);
      const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
      for (const p of walk('public')) { const r = relative('public', p).split('\\').join('/'); if (!r.startsWith('audio/music/') && r !== 'sw.js') files.add(r); }
      const list = [...files].sort();
      const h = createHash('sha1');
      for (const f of list) { h.update(f); const b = bundle[f]; if (b) h.update(b.type === 'asset' ? String(b.source.length) : b.code); else if (f !== './') { try { h.update(String(statSync(join('public', f)).size)); } catch { /* the page */ } } }
      const src = readFileSync('src/sw.template.js', 'utf8').replace('__VERSION__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(list));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  base: './',
  // In development the save service runs beside Vite with `npx wrangler dev`.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [offline()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
