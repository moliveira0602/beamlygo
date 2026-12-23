import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cpSync, existsSync, rmSync } from 'node:fs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const common = { bundle: true, platform: 'node', target: 'node24', format: 'cjs', sourcemap: false, logLevel: 'info', legalComments: 'none', external: ['electron'] };

await build({ ...common, entryPoints: [join(root, 'src/main/main.ts')], outfile: join(root, 'dist/main/main.cjs') });
// node:sqlite é módulo embutido do Node/Electron: não é empacotado.
await build({ ...common, entryPoints: [join(root, 'src/main/server-entry.ts')], outfile: join(root, 'dist/main/server-entry.cjs'), define: { 'process.env.NODE_ENV': '"production"' } });
await build({ ...common, entryPoints: [join(root, 'src/preload/index.ts')], outfile: join(root, 'dist/preload/index.cjs') });

// Logótipo do splash (lido em runtime, junto do bundle principal).
cpSync(join(root, 'renderer/src/assets/beamly-logo.svg'), join(root, 'dist/main/beamly-logo.svg'));

// Bíblias de domínio público incluídas (ver bundled/bibles/README.md).
rmSync(join(root, 'dist/bibles'), { recursive: true, force: true });
cpSync(join(root, 'bundled/bibles'), join(root, 'dist/bibles'), { recursive: true });

// O Display é servido pelo servidor local a partir de dist/display.
for (const app of ['display', 'remote', 'stage']) {
  const dist = join(root, `../${app}/dist`);
  if (!existsSync(dist)) throw new Error(`Compile primeiro a app ${app} (pnpm --filter @beamly/${app} build).`);
  rmSync(join(root, `dist/${app}`), { recursive: true, force: true });
  cpSync(dist, join(root, `dist/${app}`), { recursive: true });
}
