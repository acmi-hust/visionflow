<script setup lang="ts">
import type { Exercise } from '@visionflow/shared'
import { CircleAlert, CircleCheck, LoaderCircle, VideoOff } from 'lucide-vue-next'
import { computed } from 'vue'
import { VIDEO_STATUS_LABEL } from '../../../lib/format'

const props = defineProps<{ video: Exercise['referenceVideo'] }>()

const view = computed(() => {
  switch (props.video?.status) {
    case 'ready':
      return { icon: CircleCheck, label: VIDEO_STATUS_LABEL.ready, tone: 'bg-brand-50 text-brand-700' }
    case 'processing':
      return { icon: LoaderCircle, label: VIDEO_STATUS_LABEL.processing, tone: 'bg-warning-soft text-warning' }
    case 'failed':
      return { icon: CircleAlert, label: VIDEO_STATUS_LABEL.failed, tone: 'bg-danger-soft text-danger' }
    default:
      return { icon: VideoOff, label: 'Chưa có video', tone: 'bg-canvas text-muted' }
  }
})
</script>

<template>
  <span class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium" :class="view.tone">
    <component :is="view.icon" class="size-3.5" :class="{ 'animate-spin': video?.status === 'processing' }" aria-hidden="true" />
    {{ view.label }}
  </span>
</template>
