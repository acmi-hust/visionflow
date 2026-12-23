<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{ label: string; value: string | number; icon: Component; hint?: string }>()
</script>

<!-- One number of the dashboard summary row (mockup: 12 Patients, 28 Assigned Exercises, ...). -->
<template>
  <div class="card flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:gap-4">
    <div class="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
      <component :is="icon" class="size-6" aria-hidden="true" />
    </div>
    <div class="min-w-0">
      <p class="text-2xl font-semibold text-ink tabular-nums">{{ value }}</p>
      <p class="truncate text-sm text-muted">{{ label }}</p>
      <p v-if="hint" class="truncate text-xs text-muted">{{ hint }}</p>
    </div>
  </div>
</template>
