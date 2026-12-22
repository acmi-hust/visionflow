import { expect, it } from 'vitest'
import { hashPassword, verifyPassword } from './password'

it('accepts only the password that was hashed', async () => {
  const stored = await hashPassword('correct-password')

  expect(await verifyPassword('correct-password', stored)).toBe(true)
  expect(await verifyPassword('wrong-password', stored)).toBe(false)
})

it('gives the same password a different hash each time', async () => {
  expect(await hashPassword('same')).not.toBe(await hashPassword('same'))
})
