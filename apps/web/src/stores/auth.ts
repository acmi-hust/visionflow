import type { User, UserRole } from '@visionflow/shared'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { orpc } from '../lib/orpc'

/** Holds the authenticated session user loaded from the HttpOnly cookie via `auth.me`. */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const role = computed<UserRole | null>(() => user.value?.role ?? null)

  let loaded: Promise<void> | null = null

  /**
   * Called by the router before the first page so a reload keeps the user logged in.
   * Reuses the settled check once loaded; resets on transient error so a later retry works.
   */
  function ensureLoaded() {
    if (loaded) return loaded
    loaded = orpc.auth
      .me()
      .then((me) => {
        user.value = me
      })
      .catch(() => {
        user.value = null
        loaded = null
      })
    return loaded
  }

  async function login(email: string, password: string): Promise<User> {
    const loggedIn = await orpc.auth.login({ email, password })
    user.value = loggedIn
    loaded = Promise.resolve()
    return loggedIn
  }

  async function logout() {
    try {
      await orpc.auth.logout()
    } finally {
      user.value = null
      loaded = Promise.resolve()
    }
  }

  return { user, role, ensureLoaded, login, logout }
})
