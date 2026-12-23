<script setup lang="ts">
import type { User } from '@visionflow/shared'
import { ArrowLeft, Menu } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import BrandMark from './BrandMark.vue'
import UserMenu from './UserMenu.vue'

defineProps<{
  title: string
  description?: string
  /** Parent page on a sub-page, e.g. "Bệnh nhân" above "Hồ sơ bệnh nhân". */
  parent?: { label: string; to: string }
  user: User
}>()
defineEmits<{ openMenu: []; logout: [] }>()
</script>

<!--
  Desktop: breadcrumb, page title and subtitle on the left, account menu on the right (mockup).
  Mobile: menu button, logo and a short title.
-->
<template>
  <header class="border-b border-line bg-surface/95 backdrop-blur">
    <div class="flex min-h-16 items-center gap-3 px-4 sm:px-6 lg:min-h-20 lg:px-8">
      <button
        type="button"
        class="-ml-2 grid size-11 place-items-center rounded-lg text-ink hover:bg-canvas lg:hidden"
        aria-label="Mở menu"
        @click="$emit('openMenu')"
      >
        <Menu class="size-6" aria-hidden="true" />
      </button>
      <BrandMark compact :dark="false" class="lg:hidden" />

      <p class="min-w-0 flex-1 truncate text-base font-semibold text-ink lg:hidden">{{ title }}</p>

      <div class="hidden min-w-0 flex-1 lg:block">
        <!-- "← Bài tập / Tạo bài tập", as in the mockup. The arrow goes back to the parent page. -->
        <nav v-if="parent" aria-label="Breadcrumb" class="mb-0.5 flex items-center gap-1.5 text-xs text-muted">
          <RouterLink :to="{ name: parent.to }" class="inline-flex items-center gap-1.5 hover:text-ink hover:underline">
            <ArrowLeft class="size-3.5" aria-hidden="true" />
            {{ parent.label }}
          </RouterLink>
          <span aria-hidden="true">/</span>
          <span aria-current="page" class="truncate">{{ title }}</span>
        </nav>
        <h1 class="truncate text-xl font-semibold tracking-tight text-ink">{{ title }}</h1>
        <p v-if="description" class="truncate text-sm text-muted">{{ description }}</p>
      </div>

      <UserMenu :user="user" @logout="$emit('logout')" />
    </div>
  </header>
</template>
