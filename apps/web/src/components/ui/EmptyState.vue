<script setup lang="ts">
import { Inbox } from 'lucide-vue-next'
import type { Component } from 'vue'

withDefaults(defineProps<{ title: string; description?: string; icon?: Component }>(), {
  description: undefined,
  icon: () => Inbox,
})
</script>

<!-- Shown when a list has no data yet. Put an action button in the default slot. -->
<template>
  <div class="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
    <div class="grid size-12 place-items-center rounded-full bg-brand-50 text-brand-600">
      <component :is="icon" class="size-6" aria-hidden="true" />
    </div>
    <div>
      <p class="font-medium text-ink">{{ title }}</p>
      <p v-if="description" class="mt-1 max-w-sm text-sm text-muted">{{ description }}</p>
    </div>
    <slot />
  </div>
</template>
