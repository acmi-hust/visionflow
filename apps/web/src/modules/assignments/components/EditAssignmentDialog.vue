<script setup lang="ts">
import type { PatientAssignment } from '@visionflow/shared'
import { Save, X } from 'lucide-vue-next'
import { computed, ref, useId, watch } from 'vue'
import { apiErrorMessage } from '../../../lib/apiError'
import { EXERCISE_TYPE_LABEL } from '../../../lib/format'
import { orpc } from '../../../lib/orpc'
import { configurationProblem, defaultConfiguration } from '../../exercises/assignmentConfig'
import AssignmentConfigFields from '../../exercises/components/AssignmentConfigFields.vue'

const props = defineProps<{ assignment: PatientAssignment | null }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()

const id = useId()
const dialog = ref<HTMLDialogElement | null>(null)
const configuration = ref(defaultConfiguration())
const saving = ref(false)
const error = ref('')

watch(open, (isOpen) => {
  if (isOpen && props.assignment) {
    configuration.value = { ...props.assignment.configuration }
    error.value = ''
    dialog.value?.showModal()
  } else {
    dialog.value?.close()
  }
})

const unchanged = computed(() => {
  const before = props.assignment?.configuration
  const after = configuration.value
  return (
    !!before &&
    before.targetHand === after.targetHand &&
    before.repetitions === after.repetitions &&
    before.sets === after.sets &&
    before.holdSeconds === after.holdSeconds
  )
})
const problem = computed(() => configurationProblem(configuration.value) ?? (unchanged.value ? 'Chưa thay đổi thông số nào.' : null))

async function submit() {
  if (!props.assignment || problem.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await orpc.assignments.update({ id: props.assignment.id, configuration: configuration.value })
    emit('saved')
    open.value = false
  } catch (caught) {
    error.value = apiErrorMessage(caught)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    :aria-labelledby="`${id}-title`"
    class="m-auto w-[calc(100%-2rem)] max-w-lg rounded-card bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/50"
    @close="open = false"
  >
    <form v-if="open && assignment" class="flex max-h-[min(90dvh,40rem)] flex-col" @submit.prevent="submit">
      <header class="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div class="min-w-0">
          <h2 :id="`${id}-title`" class="text-lg font-semibold">Sửa thông số bài tập</h2>
          <p class="truncate text-sm text-muted">{{ assignment.exerciseName }} · {{ EXERCISE_TYPE_LABEL[assignment.exerciseType] }}</p>
        </div>
        <button type="button" class="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas" aria-label="Đóng" @click="open = false">
          <X class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="grid gap-5 overflow-y-auto px-5 py-4">
        <AssignmentConfigFields v-model="configuration" />
        <p class="rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Bệnh nhân sẽ tập theo thông số mới. Các phiên đã tập vẫn giữ kết quả theo thông số cũ.
        </p>
      </div>

      <footer class="flex flex-col gap-2 border-t border-line px-5 py-4">
        <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
        <p v-else-if="problem" class="text-sm text-muted">{{ problem }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" :disabled="saving" @click="open = false">Hủy</button>
          <button type="submit" class="btn-primary" :disabled="Boolean(problem) || saving">
            <Save class="size-4" aria-hidden="true" /> {{ saving ? 'Đang lưu…' : 'Lưu thông số' }}
          </button>
        </div>
      </footer>
    </form>
  </dialog>
</template>
