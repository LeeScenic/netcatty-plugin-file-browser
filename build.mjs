import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

await rm('dist/package', { recursive: true, force: true });
await mkdir('dist/package', { recursive: true });

const result = await build({
  entryPoints: ['src/index.jsx'],
  outfile: 'dist/package/dist/index.js',
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  loader: {
    '.css': 'text',
  },
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  legalComments: 'none',
  metafile: true,
});

await writeFile('dist/build-metafile.json', JSON.stringify(result.metafile, null, 2));

for (const file of ['netcatty.plugin.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  try {
    await cp(file, `dist/package/${file}`);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

const bundle = await readFile('dist/package/dist/index.js', 'utf8');
if (/\b(?:eval|new Function)\s*\(/.test(bundle)) {
  throw new Error('The browser bundle contains forbidden dynamic evaluation.');
}

console.log('Built dist/package/dist/index.js');
