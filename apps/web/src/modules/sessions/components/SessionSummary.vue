<script setup lang="ts">
import type { ResultMetrics } from '@visionflow/shared'
import { CircleCheck, Hand, Repeat, Timer } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import ErrorState from '../../../components/ui/ErrorState.vue'
import LoadingState from '../../../components/ui/LoadingState.vue'
import StatCard from '../../../components/ui/StatCard.vue'
import { formatPercent } from '../../../lib/format'
import { formatDuration } from '../sessionText'

defineProps<{ metrics: ResultMetrics; target: number; saving: boolean; error: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <div>
    <LoadingState v-if="saving" label="Đang lưu kết quả…" />
    <div v-else-if="error" class="card">
      <ErrorState title="Chưa lưu được kết quả" :message="error" @retry="$emit('retry')" />
    </div>
    <template v-else>
      <div class="mb-5 flex items-center gap-3">
        <CircleCheck class="size-8 text-success" aria-hidden="true" />
        <div>
          <h2 class="text-lg font-semibold text-ink">Đã lưu kết quả buổi tập</h2>
          <p class="text-sm text-muted">Bác sĩ của bạn sẽ thấy kết quả này.</p>
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-3">
        <StatCard label="Số lần hoàn thành" :value="`${metrics.repCount}/${target}`" :icon="Repeat" />
        <StatCard label="Thời gian tập" :value="formatDuration(metrics.durationSeconds)" :icon="Timer" />
        <StatCard label="Nhận rõ bàn tay" :value="formatPercent(metrics.validTrackingRatio)" :icon="Hand" />
      </div>
      <RouterLink :to="{ name: 'my-exercises' }" class="btn-primary mt-6 w-full sm:w-auto">Về danh sách bài tập</RouterLink>
    </template>
  </div>
</template>
