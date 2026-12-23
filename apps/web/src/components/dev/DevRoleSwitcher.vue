<script setup lang="ts">
import type { UserRole } from '@visionflow/shared'
import { useRoute, useRouter } from 'vue-router'
import { HOME_BY_ROLE, ROLE_LABEL } from '../../config/navigation'
import { useAuthStore } from '../../stores/auth'

/*
 * Development only (App.vue shows it when import.meta.env.DEV), until #9 adds real login.
 * Switches between the seed roles to check each menu and the route guard.
 */
const auth = useAuthStore()
const router = useRouter()
const route = useRoute()
const roles: UserRole[] = ['doctor', 'patient', 'admin']

async function onChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value === 'logout') {
    await auth.logout()
    await router.push({ name: 'login' })
  } else {
    await auth.devLoginAs(value as UserRole)
    await router.push({ name: HOME_BY_ROLE[value as UserRole] })
  }
}
</script>

<template>
  <label
    class="fixed right-3 z-30 flex items-center gap-2 rounded-lg border border-dashed border-warning bg-surface/95 px-2 py-1 text-xs text-warning shadow-card lg:bottom-3"
    :class="route.meta.layout === 'focus' || route.meta.public ? 'bottom-3' : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'"
  >
    DEV
    <select class="rounded border border-line bg-surface px-1 py-0.5 text-ink" :value="auth.role ?? 'logout'" @change="onChange">
      <option v-for="role in roles" :key="role" :value="role">{{ ROLE_LABEL[role] }}</option>
      <option value="logout">Chưa đăng nhập</option>
    </select>
  </label>
</template>
