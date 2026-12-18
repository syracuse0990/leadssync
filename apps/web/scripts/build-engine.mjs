import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const output = join(root, 'apps/web/src/design/generated/geometry.wasm')
// This dependency-free crate can build independently of the API's lockfile,
// native linker and target directory, including during a parallel API build.
const { stdout, error, status } = spawnSync(
  'rustc',
  [
    '--edition=2024',
    '--crate-name=leadssync_design_engine',
    '--crate-type=cdylib',
    '--target=wasm32-unknown-unknown',
    '-Copt-level=s',
    '-Cpanic=abort',
    '-Cstrip=symbols',
    'crates/design-engine/src/lib.rs',
    '-o',
    '-',
  ],
  { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] },
)
if (error || status !== 0) {
  console.error('The design engine needs Rust and the wasm32-unknown-unknown target.')
  console.error('Install the target with: rustup target add wasm32-unknown-unknown')
  if (error) console.error(error.message)
  process.exit(1)
}
// Keep running Vite clients connected when tests rebuild the same engine.
if (!WebAssembly.validate(stdout)) throw new Error('Invalid design engine binary')
if (!existsSync(output) || !readFileSync(output).equals(stdout)) {
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, stdout)
}
await import('../src/design/plugins/assets/build-icons.mjs')
