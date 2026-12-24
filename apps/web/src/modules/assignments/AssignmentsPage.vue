<script setup lang="ts">
import type { MyAssignment } from '@visionflow/shared'
import { CircleCheck, ClipboardList, Hand, Play, Repeat, Timer } from 'lucide-vue-next'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import { apiErrorMessage } from '../../lib/apiError'
import { EXERCISE_TYPE_LABEL, formatDate, HAND_LABEL } from '../../lib/format'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import { reloadOnVideoError } from '../exercises/videoLink'

const assignments = useAsyncData(() => orpc.assignments.listForPatient())
const active = computed(() => assignments.data.value?.filter((item) => item.status === 'active') ?? [])
const onVideoError = reloadOnVideoError(assignments.reload)
const completed = computed(() => assignments.data.value?.filter((item) => item.status === 'completed') ?? [])

// session page is #16
function sessionLink(assignment: MyAssignment) {
  return { name: 'session', query: { assignmentId: assignment.id } }
}
</script>

<template>
  <PageHeader title="Bài tập của tôi" description="Bài tập bác sĩ đã giao cho bạn" />

  <LoadingState v-if="assignments.loading.value && !assignments.data.value" />
  <div v-else-if="assignments.error.value" class="card">
    <ErrorState :message="apiErrorMessage(assignments.error.value)" @retry="assignments.reload" />
  </div>

  <template v-else-if="assignments.data.value">
    <div v-if="active.length === 0 && completed.length === 0" class="card">
      <EmptyState :icon="ClipboardList" title="Bạn chưa có bài tập nào" description="Khi bác sĩ giao bài tập, bài sẽ hiện ở đây kèm video hướng dẫn." />
    </div>

    <section v-if="active.length" aria-labelledby="active-title">
      <h2 id="active-title" class="mb-3 font-semibold text-ink">Cần tập ({{ active.length }})</h2>
      <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <article v-for="assignment in active" :key="assignment.id" class="card flex flex-col overflow-hidden">
          <div class="aspect-video bg-sidebar">
            <video
              v-if="assignment.videoUrl"
              :src="assignment.videoUrl"
              controls
              playsinline
              preload="metadata"
              class="size-full object-contain"
              :aria-label="`Video hướng dẫn: ${assignment.exerciseSnapshot.name}`"
              @error="onVideoError"
            />
            <div v-else class="flex size-full flex-col items-center justify-center gap-2 text-sidebar-text">
              <Hand class="size-10" aria-hidden="true" />
              <span class="text-xs">Bài tập chưa có video hướng dẫn</span>
            </div>
          </div>

          <div class="flex flex-1 flex-col gap-3 p-4">
            <div>
              <h3 class="font-semibold text-ink">{{ assignment.exerciseSnapshot.name }}</h3>
              <p class="text-sm text-muted">{{ EXERCISE_TYPE_LABEL[assignment.exerciseSnapshot.exerciseType] }}</p>
            </div>

            <ul class="grid grid-cols-3 gap-2 text-center" aria-label="Thông số bài tập">
              <li class="rounded-lg bg-canvas px-2 py-2">
                <Hand class="mx-auto size-4 text-brand-600" aria-hidden="true" />
                <p class="mt-1 text-sm font-medium text-ink">{{ HAND_LABEL[assignment.configuration.targetHand] }}</p>
              </li>
              <li class="rounded-lg bg-canvas px-2 py-2">
                <Repeat class="mx-auto size-4 text-brand-600" aria-hidden="true" />
                <p class="mt-1 text-sm font-medium text-ink tabular-nums">
                  {{ assignment.configuration.repetitions }} × {{ assignment.configuration.sets }}
                </p>
                <p class="text-xs text-muted">lần × hiệp</p>
              </li>
              <li class="rounded-lg bg-canvas px-2 py-2">
                <Timer class="mx-auto size-4 text-brand-600" aria-hidden="true" />
                <p class="mt-1 text-sm font-medium text-ink tabular-nums">{{ assignment.configuration.holdSeconds }} giây</p>
                <p class="text-xs text-muted">giữ tư thế</p>
              </li>
            </ul>

            <p v-if="assignment.exerciseSnapshot.description" class="text-sm whitespace-pre-line text-ink">
              {{ assignment.exerciseSnapshot.description }}
            </p>
            <p class="text-xs text-muted">Giao ngày {{ formatDate(assignment.createdAt) }}</p>

            <RouterLink :to="sessionLink(assignment)" class="btn-primary mt-auto">
              <Play class="size-4" aria-hidden="true" /> Bắt đầu tập
            </RouterLink>
          </div>
        </article>
      </div>
    </section>

    <section v-if="completed.length" aria-labelledby="completed-title" :class="{ 'mt-8': active.length }">
      <h2 id="completed-title" class="mb-3 font-semibold text-ink">Đã hoàn thành ({{ completed.length }})</h2>
      <ul class="card divide-y divide-line">
        <li v-for="assignment in completed" :key="assignment.id" class="flex items-center gap-3 px-4 py-3">
          <CircleCheck class="size-5 shrink-0 text-success" aria-hidden="true" />
          <div class="min-w-0">
            <p class="truncate font-medium text-ink">{{ assignment.exerciseSnapshot.name }}</p>
            <p class="text-sm text-muted">
              {{ HAND_LABEL[assignment.configuration.targetHand] }} · {{ assignment.configuration.repetitions }} lần ×
              {{ assignment.configuration.sets }} hiệp · giao ngày {{ formatDate(assignment.createdAt) }}
            </p>
          </div>
        </li>
      </ul>
    </section>
  </template>
</template>
