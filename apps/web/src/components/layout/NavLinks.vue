<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { NavItem } from '../../config/navigation'

defineProps<{ items: NavItem[] }>()
</script>

<!-- Vertical menu, used by the desktop sidebar and the mobile drawer. -->
<template>
  <ul class="space-y-1">
    <li v-for="item in items" :key="item.to">
      <RouterLink v-slot="{ href, navigate, isActive }" :to="{ name: item.to }" custom>
        <a
          :href="href"
          :aria-current="isActive ? 'page' : undefined"
          class="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors"
          :class="isActive ? 'bg-brand-600 text-white' : 'text-sidebar-text hover:bg-sidebar-hover hover:text-white'"
          @click="navigate"
        >
          <component :is="item.icon" class="size-5 shrink-0" aria-hidden="true" />
          {{ item.label }}
        </a>
      </RouterLink>
    </li>
  </ul>
</template>
