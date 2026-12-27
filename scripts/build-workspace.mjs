import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const notices = ['lucide/LICENSE', 'number-flow/LICENSE.md', 'daisyui/LICENSE']
  .map((file) => readFileSync('node_modules/' + file, 'utf8'))
  .join('\n');
await build({
  entryPoints: ['scripts/workspace-components.mjs'],
  bundle: true,
  minify: true,
  format: 'iife',
  banner: { js: '/*!\n' + notices + '\n*/' },
  outfile: 'frontend/assets/vendor/workspace.min.js',
});
