<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean; dark?: boolean }>(), { compact: false, dark: true })
</script>

<template>
  <div class="flex items-center gap-2.5">
    <svg viewBox="0 0 32 32" class="size-8 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="9" class="fill-brand-500" />
      <path d="M8 9.5 16 23l8-13.5" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <div v-if="!compact" class="leading-tight">
      <p class="font-semibold" :class="dark ? 'text-white' : 'text-ink'">VisionFlow</p>
      <p class="text-[11px]" :class="dark ? 'text-sidebar-text' : 'text-muted'">Rehabilitation Monitoring</p>
    </div>
  </div>
</template>
