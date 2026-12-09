import { afterEach, expect, it, vi } from 'vitest'
import { scoreLayoutYield } from './score-layout-yield'

afterEach(() => vi.restoreAllMocks())

it('yields initially and at the 8ms boundary while checking cancellation between yields', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
  const schedule = vi.fn(async () => {})
  const controller = new AbortController()
  const next = scoreLayoutYield(schedule, controller.signal)
  await next()
  clock.mockReturnValue(7.99)
  await next()
  expect(schedule).toHaveBeenCalledOnce()
  clock.mockReturnValue(8)
  await next()
  expect(schedule).toHaveBeenCalledTimes(2)
  controller.abort()
  await expect(next()).rejects.toMatchObject({ name: 'AbortError' })
  expect(schedule).toHaveBeenCalledTimes(2)
})
