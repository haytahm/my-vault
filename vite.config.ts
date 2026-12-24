import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Only our own files run, and only two addresses can be reached.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:",
  "manifest-src 'self'", "worker-src 'self'", "connect-src 'self' https://api.github.com https://api.pwnedpasswords.com",
  "base-uri 'none'", "form-action 'none'",
].join('; ');

const PUBLIC = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

function hardenAndCache(): Plugin {
  return {
    name: 'harden-and-cache', apply: 'build', enforce: 'post',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    generateBundle(_options, bundle) {
      const files = [...PUBLIC, ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map'))];
      const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const CACHE='my-vault-${version}';const FILES=${JSON.stringify(files)};
self.addEventListener('install',(e)=>{e.waitUntil(caches.open(CACHE).then((c)=>c.addAll(FILES.map((f)=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',(e)=>{e.waitUntil(caches.keys().then((keys)=>Promise.all(keys.filter((k)=>k.startsWith('my-vault-')&&k!==CACHE).map((k)=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',(e)=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
if(r.mode==='navigate'){e.respondWith(fetch(r).catch(()=>caches.match('./')));return}
e.respondWith(caches.match(r,{ignoreVary:true}).then((hit)=>hit||fetch(r)))});
` });
    },
  };
}

export default defineConfig({ base: './', plugins: [react(), hardenAndCache()], build: { target: 'es2023', assetsInlineLimit: 0 }, worker: { format: 'es' } });
