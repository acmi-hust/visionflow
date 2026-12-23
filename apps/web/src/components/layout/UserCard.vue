<script setup lang="ts">
import type { User } from '@visionflow/shared'
import { LogOut } from 'lucide-vue-next'
import { ROLE_LABEL } from '../../config/navigation'
import { initials } from '../../lib/initials'

defineProps<{ user: User }>()
defineEmits<{ logout: [] }>()
</script>

<!-- Bottom of the sidebar and the drawer: who is logged in, and the logout button. -->
<template>
  <div class="flex items-center gap-3 rounded-lg p-2">
    <span class="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
      {{ initials(user.name) }}
    </span>
    <div class="min-w-0 flex-1 leading-tight">
      <p class="truncate text-sm font-medium text-white">{{ user.name }}</p>
      <p class="text-xs text-sidebar-text">{{ ROLE_LABEL[user.role] }}</p>
    </div>
    <button
      type="button"
      class="grid size-11 shrink-0 place-items-center rounded-lg text-sidebar-text hover:bg-sidebar-hover hover:text-white"
      aria-label="Đăng xuất"
      title="Đăng xuất"
      @click="$emit('logout')"
    >
      <LogOut class="size-5" aria-hidden="true" />
    </button>
  </div>
</template>
