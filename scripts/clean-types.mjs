/**
 * Remove the emitted declaration tree before `tsc -p tsconfig.build.json`.
 *
 * `emitDeclarationOnly` never deletes files whose source disappeared, so a
 * deleted module would keep shipping its stale `.d.ts` in the tarball. This is
 * a clean-room step, not a formatter: only `lib/types` (owned by the build) is
 * touched.
 */
import { rmSync } from 'node:fs'

rmSync('lib/types', { recursive: true, force: true })
