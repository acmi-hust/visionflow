import type { User } from '@visionflow/shared'
import { defineStore } from 'pinia'
import { ref } from 'vue'

/** Who is logged in. Issue #9 fills it from auth.me; the app shell (#11) reads the role. */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  return { user }
})
