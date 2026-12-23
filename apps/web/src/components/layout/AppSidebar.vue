<script setup lang="ts">
import type { User } from '@visionflow/shared'
import type { NavItem } from '../../config/navigation'
import BrandMark from './BrandMark.vue'
import NavLinks from './NavLinks.vue'
import UserCard from './UserCard.vue'

defineProps<{ items: NavItem[]; user: User }>()
defineEmits<{ logout: [] }>()
</script>

<!-- Desktop only (lg and up). Stays in place while the page scrolls. -->
<template>
  <aside class="sticky top-0 flex h-dvh w-64 shrink-0 flex-col bg-sidebar px-4 py-5">
    <BrandMark class="px-2" />
    <nav aria-label="Menu chính" class="mt-8 flex-1 overflow-y-auto">
      <NavLinks :items="items" />
      <!-- Divider under the main menu, as in the mockup. -->
      <hr class="mx-3 mt-4 border-sidebar-border" />
    </nav>
    <div class="border-t border-sidebar-border pt-3">
      <UserCard :user="user" @logout="$emit('logout')" />
    </div>
  </aside>
</template>
