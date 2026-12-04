import { writeFileSync } from 'node:fs'
import type { Reporter, TestSpecification } from 'vitest/node'

/** Release type checking after the unit worker's initial module-loading phase. */
export default class UnitProgressReporter implements Reporter {
  private remaining = Infinity
  onTestRunStart(specifications: ReadonlyArray<TestSpecification>) {
    this.remaining = Math.max(1, Math.ceil(specifications.length / 4))
  }
  onTestModuleEnd() {
    if (--this.remaining === 0 && process.env.M3N_UNIT_TYPES_READY) {
      writeFileSync(process.env.M3N_UNIT_TYPES_READY, '')
    }
  }
}
