// Builds the browser extension into dist-ext, and its download into dist.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import { strToU8, zipSync } from 'fflate';
import { build } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const out = 'dist-ext';
rmSync(out, { recursive: true, force: true });
await build({
  configFile: false, root: 'extension', base: './', publicDir: false, logLevel: 'warn', plugins: [react()], worker: { format: 'es' },
  build: {
    outDir: `../${out}`, emptyOutDir: true, target: 'es2023', assetsInlineLimit: 0, modulePreload: false,
    rolldownOptions: {
      input: { popup: 'extension/popup.html', clear: 'extension/clear.html', background: 'extension/background.ts' },
      output: { entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
    },
  },
});
// The fixed public key keeps the same identity, and so the same saved data, wherever the folder is.
const manifest = { ...JSON.parse(readFileSync('extension/manifest.json', 'utf8')), version, key: readFileSync('extension/key.txt', 'utf8').trim() };
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
for (const icon of ['icon-32.png', 'icon-128.png']) copyFileSync(join('extension', icon), join(out, icon));

const files = {};
const add = (folder) => {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) add(path);
    else files[`my-vault-extension/${relative(out, path).replaceAll('\\', '/')}`] = new Uint8Array(readFileSync(path));
  }
};
add(out);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/extension.zip', zipSync(files, { level: 9 }));
writeFileSync('dist/extension.json', strToU8(JSON.stringify({ version })));
console.log(`extension ${version}: ${Object.keys(files).length} files`);
