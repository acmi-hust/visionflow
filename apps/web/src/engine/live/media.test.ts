import { describe, expect, it } from 'vitest'
import { cameraErrorKind } from './media'

describe('cameraErrorKind', () => {
  it('tells a refused permission from a missing camera and other failures', () => {
    expect(cameraErrorKind(new DOMException('', 'NotAllowedError'))).toBe('denied')
    expect(cameraErrorKind(new DOMException('', 'NotFoundError'))).toBe('not_found')
    expect(cameraErrorKind(new DOMException('', 'NotReadableError'))).toBe('unavailable')
    expect(cameraErrorKind('no media devices')).toBe('unavailable')
  })
})
