/**
 * Only follow redirects inside this site. "//evil.com" or "https://evil.com" would send the
 * user to another site right after login (open redirect). Browsers read "/\" like "//".
 * "/login" itself is refused too, or a logged-in user would loop on the login page.
 */
export function safeRedirect(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  if (value.startsWith('//') || value.startsWith('/\\') || value.startsWith('/login')) return null
  return value
}
