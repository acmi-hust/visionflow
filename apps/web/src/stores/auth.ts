import type { User, UserRole } from '@visionflow/shared'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/** Who is logged in. Issue #9 fills it from auth.me; the app shell (#11) reads the role. */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const role = computed<UserRole | null>(() => user.value?.role ?? null)

  let loaded: Promise<void> | null = null

  /**
   * Called by the router before the first page, so a reload keeps the user logged in.
   * Runs once; later calls reuse the same result.
   */
  function ensureLoaded() {
    return (loaded ??= (async () => {
      // Issue #9: user.value = await orpc.auth.me() (null when not logged in).
      if (import.meta.env.DEV) user.value = (await import('./devUsers')).readDevUser()
    })())
  }

  async function logout() {
    // Issue #9: await orpc.auth.logout()
    if (import.meta.env.DEV) (await import('./devUsers')).saveDevRole(null)
    user.value = null
  }

  /** Development only, until #9: pretend to be logged in as a role to test each menu. */
  async function devLoginAs(devRole: UserRole) {
    if (import.meta.env.DEV) user.value = (await import('./devUsers')).saveDevRole(devRole)
  }

  return { user, role, ensureLoaded, logout, devLoginAs }
})
