import { expect, it } from 'vitest'
import { exactScoreWidthPolicy, withScoreWidthCandidatePolicy, scoreWidthPolicyState } from './width-candidate-policy.js'

it('scopes exact incumbent bounds independently of nested measurements and restores them after errors', () => {
  const widthBound = { width: 600, quality: .5 }
  expect(() => withScoreWidthCandidatePolicy({widthBound}, () => {
    expect(scoreWidthPolicyState().widthBound).toBe(widthBound)
    withScoreWidthCandidatePolicy(exactScoreWidthPolicy, () => expect(scoreWidthPolicyState().widthBound).toBeUndefined())
    expect(scoreWidthPolicyState().widthBound).toBe(widthBound)
    throw new Error('finished')
  })).toThrow('finished')
  expect(scoreWidthPolicyState().widthBound).toBeUndefined()
})

it('rejects holding a measurement policy across asynchronous work and restores its scope', () => {
  expect(() => withScoreWidthCandidatePolicy({ widthBound: { width: 600, quality: .5 } }, () => Promise.resolve(1)))
    .toThrow('must be synchronous')
  expect(scoreWidthPolicyState()).toBe(exactScoreWidthPolicy)
})
