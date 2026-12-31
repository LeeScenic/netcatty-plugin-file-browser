import { mkdir, writeFile } from 'node:fs/promises';
import {
  checkPluginCompatibility,
  packPlugin,
  validateTarget,
} from '@netcatty/plugin-cli';

const stage = await validateTarget('dist/package');
const features = stage.manifest.features?.required ?? [];
const compatibility = checkPluginCompatibility(stage.manifest, {
  netcattyVersion: '1.2.4',
  apiVersion: '0.1.0-internal.1',
  features,
});
if (!compatibility.compatible) {
  throw new Error(compatibility.errors.join('\n'));
}

await mkdir('dist', { recursive: true });
const fileName = `netcatty-explorer-${stage.manifest.version}.ncpkg`;
const result = await packPlugin('dist/package', `dist/${fileName}`);
await validateTarget(result.outputPath);
await writeFile(
  'dist/SHA256SUMS',
  `${result.sha256}  ${fileName}\n`,
  'utf8',
);

console.log(
  `Validated ${result.fileCount} files: ${result.outputPath}\nSHA256 ${result.sha256}`,
);
