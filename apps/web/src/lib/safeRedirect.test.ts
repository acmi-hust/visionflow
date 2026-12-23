import { expect, it } from 'vitest'
import { safeRedirect } from './safeRedirect'

it('keeps paths inside the site', () => {
  expect(safeRedirect('/patients')).toBe('/patients')
  expect(safeRedirect('/patients/abc?tab=history')).toBe('/patients/abc?tab=history')
})

it('refuses other sites, the login page and non-strings', () => {
  for (const value of ['//evil.com', '/\\evil.com', 'https://evil.com', 'patients', '/login', '/login?redirect=/x']) {
    expect(safeRedirect(value)).toBeNull()
  }
  expect(safeRedirect(['/patients'])).toBeNull()
  expect(safeRedirect(undefined)).toBeNull()
})
