<script setup lang="ts">
import type { User } from '@visionflow/shared'
import { Menu } from 'lucide-vue-next'
import { ROLE_LABEL } from '../../config/navigation'
import { initials } from '../../lib/initials'
import BrandMark from './BrandMark.vue'

defineProps<{ title: string; user: User }>()
defineEmits<{ openMenu: [] }>()
</script>

<template>
  <header class="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
    <div class="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
      <!-- Mobile: menu button and logo. Desktop has the sidebar instead. -->
      <button
        type="button"
        class="-ml-2 grid size-11 place-items-center rounded-lg text-ink hover:bg-canvas lg:hidden"
        aria-label="Mở menu"
        @click="$emit('openMenu')"
      >
        <Menu class="size-6" aria-hidden="true" />
      </button>
      <BrandMark compact :dark="false" class="lg:hidden" />

      <!-- Desktop pages show their title in PageHeader, so the top bar shows it on mobile only. -->
      <p class="min-w-0 flex-1 truncate text-base font-semibold text-ink lg:invisible">{{ title }}</p>

      <div class="flex items-center gap-3">
        <div class="hidden text-right leading-tight sm:block">
          <p class="text-sm font-medium text-ink">{{ user.name }}</p>
          <p class="text-xs text-muted">{{ ROLE_LABEL[user.role] }}</p>
        </div>
        <span
          class="grid size-9 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800"
          aria-hidden="true"
        >
          {{ initials(user.name) }}
        </span>
      </div>
    </div>
  </header>
</template>
