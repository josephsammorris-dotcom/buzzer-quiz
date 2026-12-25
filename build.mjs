// Builds the game into dist/: bundles the code with esbuild and copies the page, styles and assets.
import { build } from 'esbuild'; import fs from 'fs'; import path from 'path';
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist');
const r = await build({ entryPoints: { game: 'src/main.js' }, bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', outdir: 'dist', chunkNames: 'chunks/[name]-[hash]', metafile: true, legalComments: 'none', logLevel: 'warning' });
fs.copyFileSync('src/index.html', 'dist/index.html'); fs.copyFileSync('src/styles.css', 'dist/styles.css'); fs.cpSync('assets', 'dist', { recursive: true });
let n = 0; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : n += fs.statSync(path.join(d, e.name)).size); walk('dist');
for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(f, (o.bytes / 1024).toFixed(0) + ' KB'); console.log('dist total', (n / 1e6).toFixed(1) + ' MB');
