<script setup lang="ts">
import type { ExerciseItem, PatientSummary } from '@visionflow/shared'
import { Send, X } from 'lucide-vue-next'
import { computed, ref, useId, watch } from 'vue'
import { apiErrorMessage, assignErrorMessage, duplicatePatientIds } from '../../../lib/apiError'
import { EXERCISE_TYPE_LABEL } from '../../../lib/format'
import { orpc } from '../../../lib/orpc'
import { configurationProblem, defaultConfiguration } from '../assignmentConfig'
import AssignmentConfigFields from './AssignmentConfigFields.vue'
import PatientPicker from './PatientPicker.vue'

type Picked = Pick<PatientSummary, 'id' | 'name' | 'email'>

// opened with an exercise (library) or a patient (patient page)
const props = defineProps<{ exercise?: ExerciseItem | null; patient?: Picked | null }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ assigned: [count: number] }>()

const id = useId()
const dialog = ref<HTMLDialogElement | null>(null)
const exerciseId = ref('')
const patients = ref<Picked[]>([])
const configuration = ref(defaultConfiguration())
const saving = ref(false)
const error = ref('')
const duplicateNames = ref<string[]>([])
watch([exerciseId, patients], () => (duplicateNames.value = []))

const exercises = ref<ExerciseItem[] | null>(null)
const exercisesError = ref('')
async function loadExercises() {
  exercisesError.value = ''
  try {
    exercises.value = await orpc.exercises.list()
  } catch (caught) {
    exercisesError.value = apiErrorMessage(caught)
  }
}
const assignable = computed(() => (exercises.value ?? []).filter((item) => !item.referenceVideo || item.referenceVideo.status === 'ready'))

watch(open, (isOpen) => {
  if (isOpen) {
    exerciseId.value = props.exercise?.id ?? ''
    patients.value = props.patient ? [props.patient] : []
    configuration.value = defaultConfiguration()
    error.value = ''
    duplicateNames.value = []
    if (!props.exercise) void loadExercises()
    dialog.value?.showModal()
  } else {
    dialog.value?.close()
  }
})

const problem = computed(() => {
  if (!exerciseId.value) return 'Chọn bài tập.'
  if (patients.value.length === 0) return 'Chọn ít nhất một bệnh nhân.'
  return configurationProblem(configuration.value)
})

async function submit() {
  if (problem.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const created = await orpc.assignments.create({
      exerciseId: exerciseId.value,
      patientIds: patients.value.map((patient) => patient.id),
      configuration: configuration.value,
      allowDuplicate: duplicateNames.value.length > 0,
    })
    emit('assigned', created.length)
    open.value = false
  } catch (caught) {
    const ids = duplicatePatientIds(caught)
    if (ids.length) duplicateNames.value = patients.value.filter((patient) => ids.includes(patient.id)).map((patient) => patient.name)
    else error.value = assignErrorMessage(caught)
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
    <form v-if="open" class="flex max-h-[min(90dvh,48rem)] flex-col" @submit.prevent="submit">
      <header class="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div class="min-w-0">
          <h2 :id="`${id}-title`" class="text-lg font-semibold">Giao bài tập</h2>
          <p v-if="exercise" class="truncate text-sm text-muted">
            {{ exercise.name }} · {{ EXERCISE_TYPE_LABEL[exercise.exerciseType] }}
          </p>
          <p v-else-if="patient" class="truncate text-sm text-muted">Cho {{ patient.name }}</p>
        </div>
        <button type="button" class="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas" aria-label="Đóng" @click="open = false">
          <X class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="grid gap-5 overflow-y-auto px-5 py-4">
        <div v-if="!exercise">
          <label :for="`${id}-exercise`" class="mb-1.5 block text-sm font-medium">Bài tập <span class="text-danger">*</span></label>
          <p v-if="exercisesError" role="alert" class="text-sm text-danger">
            {{ exercisesError }}
            <button type="button" class="ml-1 font-medium underline" @click="loadExercises">Thử lại</button>
          </p>
          <select
            v-else
            :id="`${id}-exercise`"
            v-model="exerciseId"
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
            :disabled="!exercises"
          >
            <option value="" disabled>{{ exercises ? 'Chọn một bài tập' : 'Đang tải…' }}</option>
            <option v-for="item in assignable" :key="item.id" :value="item.id">
              {{ item.name }} ({{ EXERCISE_TYPE_LABEL[item.exerciseType] }}){{ item.doctorId === null ? ' · Mặc định' : '' }}
            </option>
          </select>
        </div>

        <div v-if="!patient">
          <p class="mb-1.5 text-sm font-medium">Bệnh nhân <span class="text-danger">*</span></p>
          <PatientPicker v-model="patients" />
        </div>

        <AssignmentConfigFields v-model="configuration" />

        <p class="rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Bệnh nhân nhận nội dung bài tập tại thời điểm giao. Sửa bài tập sau này không làm thay đổi bài đã giao.
        </p>
      </div>

      <footer class="flex flex-col gap-2 border-t border-line px-5 py-4">
        <p v-if="duplicateNames.length" role="alert" class="rounded-lg bg-warning-soft px-3 py-2 text-sm text-ink">
          {{ duplicateNames.join(', ') }} đang tập bài này. Bấm “Vẫn giao” nếu muốn giao thêm.
        </p>
        <p v-else-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
        <p v-else-if="problem" class="text-sm text-muted">{{ problem }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" :disabled="saving" @click="open = false">Hủy</button>
          <button type="submit" class="btn-primary" :disabled="Boolean(problem) || saving">
            <Send class="size-4" aria-hidden="true" />
            {{ saving ? 'Đang giao…' : duplicateNames.length ? 'Vẫn giao' : patients.length > 1 ? `Giao cho ${patients.length} bệnh nhân` : 'Giao bài' }}
          </button>
        </div>
      </footer>
    </form>
  </dialog>
</template>
