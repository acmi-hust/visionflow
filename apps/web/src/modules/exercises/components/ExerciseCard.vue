<script setup lang="ts">
import type { ExerciseItem } from '@visionflow/shared'
import { Hand, Pencil, Send, Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { EXERCISE_TYPE_LABEL } from '../../../lib/format'
import VideoStatusBadge from './VideoStatusBadge.vue'

const props = defineProps<{ exercise: ExerciseItem }>()
defineEmits<{ assign: []; remove: []; videoError: [] }>()

const isDefault = computed(() => props.exercise.doctorId === null)
const canAssign = computed(() => !props.exercise.referenceVideo || props.exercise.referenceVideo.status === 'ready')
</script>

<template>
  <article class="card flex flex-col overflow-hidden">
    <div class="relative aspect-video bg-sidebar">
      <video
        v-if="exercise.videoUrl"
        :src="exercise.videoUrl"
        preload="metadata"
        muted
        playsinline
        controls
        class="size-full object-contain"
        :aria-label="`Video hướng dẫn: ${exercise.name}`"
        @error="$emit('videoError')"
      />
      <div v-else class="grid size-full place-items-center text-sidebar-text">
        <Hand class="size-10" aria-hidden="true" />
      </div>
      <span
        v-if="isDefault"
        class="absolute top-2 left-2 rounded-full bg-surface/90 px-2.5 py-1 text-xs font-medium text-ink"
      >Mặc định</span>
    </div>

    <div class="flex flex-1 flex-col gap-2 p-4">
      <div class="min-w-0">
        <h3 class="truncate font-semibold text-ink">{{ exercise.name }}</h3>
        <p class="text-sm text-muted">{{ EXERCISE_TYPE_LABEL[exercise.exerciseType] }}</p>
      </div>
      <p v-if="exercise.description" class="line-clamp-2 text-sm text-muted">{{ exercise.description }}</p>
      <VideoStatusBadge v-if="!isDefault" :video="exercise.referenceVideo" class="self-start" />

      <div class="mt-auto flex flex-wrap gap-2 pt-2">
        <button
          type="button"
          class="btn-primary flex-1"
          :disabled="!canAssign"
          :title="canAssign ? undefined : 'Video chưa xử lý xong'"
          @click="$emit('assign')"
        >
          <Send class="size-4" aria-hidden="true" /> Giao bài
        </button>
        <template v-if="!isDefault">
          <RouterLink
            :to="{ name: 'exercise-edit', params: { exerciseId: exercise.id } }"
            class="btn-secondary px-3"
            :aria-label="`Sửa ${exercise.name}`"
          >
            <Pencil class="size-4" aria-hidden="true" />
          </RouterLink>
          <button type="button" class="btn-secondary px-3 text-danger" :aria-label="`Xóa ${exercise.name}`" @click="$emit('remove')">
            <Trash2 class="size-4" aria-hidden="true" />
          </button>
        </template>
      </div>
    </div>
  </article>
</template>
