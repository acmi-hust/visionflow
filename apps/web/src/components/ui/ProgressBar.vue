<script setup lang="ts">
import { computed } from 'vue'
import { formatPercent } from '../../lib/format'

const props = defineProps<{ value: number | null; label?: string }>()
const width = computed(() => `${Math.round((props.value ?? 0) * 100)}%`)
</script>

<!-- Completion bar with its percentage. null = no completed session yet. -->
<template>
  <div class="flex items-center gap-3">
    <div
      class="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-line"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="value === null ? undefined : Math.round(value * 100)"
      :aria-label="label ?? 'Mức hoàn thành'"
    >
      <div class="h-full rounded-full bg-brand-500" :style="{ width }" />
    </div>
    <span class="w-10 text-right text-sm text-ink tabular-nums">{{ formatPercent(value) }}</span>
  </div>
</template>
