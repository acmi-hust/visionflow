<script setup lang="ts">
import type { ExerciseItem } from '@visionflow/shared'
import { CircleCheck, Dumbbell, Plus, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import { apiErrorMessage } from '../../lib/apiError'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import AssignExerciseDialog from './components/AssignExerciseDialog.vue'
import ExerciseCard from './components/ExerciseCard.vue'
import { reloadOnVideoError } from './videoLink'

const library = useAsyncData(() => orpc.exercises.list())
const defaults = computed(() => library.data.value?.filter((item) => item.doctorId === null) ?? [])
const mine = computed(() => library.data.value?.filter((item) => item.doctorId !== null) ?? [])
const onVideoError = reloadOnVideoError(library.reload)

const notice = ref<string>(typeof history.state?.notice === 'string' ? history.state.notice : '')
// clear it so it doesn't show again on reload
if (notice.value) history.replaceState({ ...history.state, notice: undefined }, '')

const assigning = ref<ExerciseItem | null>(null)
const assignOpen = ref(false)
function startAssign(exercise: ExerciseItem) {
  assigning.value = exercise
  assignOpen.value = true
}
function onAssigned(count: number) {
  notice.value = `Đã giao “${assigning.value?.name}” cho ${count} bệnh nhân.`
}

const removing = ref<ExerciseItem | null>(null)
const removeOpen = ref(false)
const removeBusy = ref(false)
const removeError = ref('')
function startRemove(exercise: ExerciseItem) {
  removing.value = exercise
  removeError.value = ''
  removeOpen.value = true
}
const removeMessage = computed(() => {
  const exercise = removing.value
  if (!exercise) return ''
  const inUse = exercise.activeAssignmentCount
    ? `Bài đang được giao cho ${exercise.activeAssignmentCount} bệnh nhân. Họ vẫn tập được bản đã nhận, kể cả video.`
    : 'Bệnh nhân đã được giao bài này vẫn giữ nguyên nội dung đã nhận.'
  return `“${exercise.name}” sẽ bị xóa khỏi thư viện. ${inUse}`
})
async function confirmRemove() {
  if (!removing.value) return
  removeBusy.value = true
  removeError.value = ''
  try {
    await orpc.exercises.remove({ id: removing.value.id })
    notice.value = `Đã xóa “${removing.value.name}”.`
    removeOpen.value = false
    await library.reload()
  } catch (error) {
    removeError.value = apiErrorMessage(error)
  } finally {
    removeBusy.value = false
  }
}
</script>

<template>
  <PageHeader title="Bài tập" description="Thư viện bài tập mặc định và bài tập bạn tự tạo">
    <RouterLink :to="{ name: 'exercise-create' }" class="btn-primary">
      <Plus class="size-4" aria-hidden="true" /> Tạo bài tập
    </RouterLink>
  </PageHeader>

  <div v-if="notice" role="status" class="mb-4 flex items-center gap-3 rounded-card border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
    <CircleCheck class="size-5 shrink-0" aria-hidden="true" />
    <p class="flex-1">{{ notice }}</p>
    <button type="button" class="grid size-8 place-items-center rounded-lg hover:bg-brand-100" aria-label="Ẩn thông báo" @click="notice = ''">
      <X class="size-4" aria-hidden="true" />
    </button>
  </div>

  <LoadingState v-if="library.loading.value && !library.data.value" />
  <div v-else-if="library.error.value" class="card">
    <ErrorState :message="apiErrorMessage(library.error.value)" @retry="library.reload" />
  </div>

  <template v-else-if="library.data.value">
    <section aria-labelledby="mine-title">
      <h2 id="mine-title" class="mb-3 font-semibold text-ink">Bài tập của tôi</h2>
      <div v-if="mine.length === 0" class="card">
        <EmptyState
          :icon="Dumbbell"
          title="Bạn chưa tạo bài tập nào"
          description="Tạo bài tập riêng với video hướng dẫn, hoặc giao ngay một bài tập mặc định bên dưới."
        >
          <RouterLink :to="{ name: 'exercise-create' }" class="btn-primary">
            <Plus class="size-4" aria-hidden="true" /> Tạo bài tập
          </RouterLink>
        </EmptyState>
      </div>
      <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <ExerciseCard v-for="exercise in mine" :key="exercise.id" :exercise="exercise" @assign="startAssign(exercise)" @remove="startRemove(exercise)" @video-error="onVideoError" />
      </div>
    </section>

    <section aria-labelledby="defaults-title" class="mt-8">
      <h2 id="defaults-title" class="font-semibold text-ink">Bài tập mặc định</h2>
      <p class="mb-3 text-sm text-muted">Hai dạng động tác hệ thống hỗ trợ đánh giá bằng AI. Mọi bác sĩ đều dùng được, không sửa được.</p>
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <ExerciseCard v-for="exercise in defaults" :key="exercise.id" :exercise="exercise" @assign="startAssign(exercise)" @video-error="onVideoError" />
      </div>
    </section>
  </template>

  <AssignExerciseDialog v-model:open="assignOpen" :exercise="assigning" @assigned="onAssigned" />
  <ConfirmDialog
    v-model:open="removeOpen"
    title="Xóa bài tập?"
    :message="removeMessage"
    confirm-label="Xóa"
    :busy="removeBusy"
    :error="removeError"
    @confirm="confirmRemove"
  />
</template>
