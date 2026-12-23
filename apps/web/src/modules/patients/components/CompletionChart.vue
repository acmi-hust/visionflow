<script setup lang="ts">
import type { DoctorDashboard } from '@visionflow/shared'
import { formatPercent } from '../../../lib/format'

defineProps<{ days: DoctorDashboard['completionByDay'] }>()

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

/** "2026-12-24" → "T5". The date is already a Vietnam calendar day. */
function weekday(date: string): string {
  return WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? ''
}
</script>

<!-- Average completion per day over the last 7 days. A day without sessions has no bar. -->
<template>
  <ol class="flex h-48 items-end gap-2 sm:gap-3" aria-label="Mức hoàn thành 7 ngày qua">
    <li v-for="day in days" :key="day.date" class="flex h-full flex-1 flex-col items-center justify-end gap-2">
      <span class="text-xs text-muted tabular-nums">{{ formatPercent(day.completionRate) }}</span>
      <div class="flex w-full max-w-10 flex-1 items-end rounded-md bg-canvas">
        <div
          class="w-full rounded-md bg-brand-500"
          :style="{ height: `${Math.round((day.completionRate ?? 0) * 100)}%` }"
        />
      </div>
      <span class="text-xs text-muted">{{ weekday(day.date) }}</span>
    </li>
  </ol>
</template>
