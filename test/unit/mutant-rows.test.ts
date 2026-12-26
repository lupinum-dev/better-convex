import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { mutants } from '../mutants/mutants'

// The mutation check itself is too slow for a pull request and runs on main only. A change that
// moves or rewrites a guarded line must update its row in the same pull request, not after the merge.
it('every mutant row finds its line exactly once', () => {
  const root = join(import.meta.dirname, '../..')
  const stale = mutants
    .filter(({ file, find }) => readFileSync(join(root, file), 'utf8').split(find).length !== 2)
    .map(({ id, file }) => `${id} (${file})`)
  expect(stale).toEqual([])
})
