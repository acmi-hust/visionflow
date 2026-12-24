<script setup lang="ts">
import { exerciseTypeSchema, type ExerciseItem, type ExerciseType, type PatientSummary } from '@visionflow/shared'
import { Hand, Save, Send, UploadCloud } from 'lucide-vue-next'
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import ProgressBar from '../../components/ui/ProgressBar.vue'
import { apiErrorCode, apiErrorMessage, assignErrorMessage, duplicatePatientIds } from '../../lib/apiError'
import { EXERCISE_TYPE_HINT, EXERCISE_TYPE_LABEL, formatFileSize } from '../../lib/format'
import { orpc } from '../../lib/orpc'
import { configurationProblem, defaultConfiguration } from './assignmentConfig'
import AssignmentConfigFields from './components/AssignmentConfigFields.vue'
import PatientPicker from './components/PatientPicker.vue'
import VideoStatusBadge from './components/VideoStatusBadge.vue'
import { uploadExerciseVideo, VideoUploadCancelled, VideoUploadError, videoFileProblem } from './uploadVideo'
import { reloadOnVideoError } from './videoLink'

const route = useRoute()
const router = useRouter()
const EXERCISE_TYPES = exerciseTypeSchema.options

// set after the first save, so a retry doesn't create a duplicate
const exerciseId = ref<string | null>(null)
const current = ref<ExerciseItem | null>(null)
const loading = ref(false)
const loadError = ref<unknown>(null)

const name = ref('')
const description = ref('')
const exerciseType = ref<ExerciseType>('hand_open_close')

async function load() {
  if (!exerciseId.value) return
  loading.value = true
  loadError.value = null
  try {
    current.value = await orpc.exercises.getById({ id: exerciseId.value })
    name.value = current.value.name
    description.value = current.value.description
    exerciseType.value = current.value.exerciseType
  } catch (error) {
    loadError.value = error
  } finally {
    loading.value = false
  }
}
const notFound = computed(() => apiErrorCode(loadError.value) === 'NOT_FOUND')
const isDefault = computed(() => current.value?.doctorId === null)

const file = ref<File | null>(null)
const fileError = ref('')
const previewUrl = ref<string | null>(null)
watch(file, (chosen, _old, onCleanup) => {
  previewUrl.value = chosen ? URL.createObjectURL(chosen) : null
  const url = previewUrl.value
  onCleanup(() => url && URL.revokeObjectURL(url))
})
onUnmounted(() => previewUrl.value && URL.revokeObjectURL(previewUrl.value))
const shownVideo = computed(() => previewUrl.value ?? current.value?.videoUrl ?? null)
const onVideoError = reloadOnVideoError(async () => {
  if (previewUrl.value || !exerciseId.value || !current.value) return
  const fresh = await orpc.exercises.getById({ id: exerciseId.value })
  current.value = { ...current.value, videoUrl: fresh.videoUrl }
})

function onFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0] ?? null
  input.value = '' // choosing the same file again still fires "change"
  if (!chosen) return
  const problem = videoFileProblem(chosen)
  fileError.value = problem ?? ''
  if (!problem) file.value = chosen
}

const patients = ref<Pick<PatientSummary, 'id' | 'name' | 'email'>[]>([])
const configuration = ref(defaultConfiguration())
const duplicateNames = ref<string[]>([])
watch(patients, () => (duplicateNames.value = []))

const nameValid = computed(() => name.value.trim().length >= 1 && name.value.trim().length <= 100)
const problem = computed(() => {
  if (!nameValid.value) return 'Nhập tên bài tập (1–100 ký tự).'
  if (description.value.length > 2000) return 'Mô tả tối đa 2000 ký tự.'
  if (patients.value.length > 0) return configurationProblem(configuration.value)
  return null
})

const step = ref<'idle' | 'saving' | 'uploading' | 'assigning'>('idle')
const uploadRatio = ref(0)
const saveError = ref('')
const busy = computed(() => step.value !== 'idle')

let uploadAbort: AbortController | null = null
function stopUpload() {
  uploadAbort?.abort()
}
onUnmounted(stopUpload)

async function save() {
  if (problem.value || busy.value) return
  saveError.value = ''
  const fields = { name: name.value.trim(), description: description.value.trim(), exerciseType: exerciseType.value }

  step.value = 'saving'
  try {
    current.value = exerciseId.value
      ? await orpc.exercises.update({ id: exerciseId.value, ...fields })
      : await orpc.exercises.create(fields)
    exerciseId.value = current.value.id
  } catch (error) {
    saveError.value = apiErrorMessage(error)
    step.value = 'idle'
    return
  }

  if (file.value) {
    step.value = 'uploading'
    uploadRatio.value = 0
    uploadAbort = new AbortController()
    try {
      current.value = await uploadExerciseVideo(current.value.id, file.value, (ratio) => (uploadRatio.value = ratio), uploadAbort.signal)
      file.value = null
    } catch (error) {
      if (error instanceof VideoUploadCancelled) {
        saveError.value = 'Đã dừng tải video. Bài tập đã được lưu, bấm Lưu để tải lại hoặc bỏ video mới.'
      } else {
        const reason = error instanceof VideoUploadError ? 'Không gửi được file video, vui lòng thử lại.' : apiErrorMessage(error)
        saveError.value = `Đã lưu bài tập nhưng chưa tải được video. ${reason}`
      }
      step.value = 'idle'
      return
    } finally {
      uploadAbort = null
    }
  }

  let assignedCount = 0
  if (patients.value.length > 0) {
    step.value = 'assigning'
    try {
      assignedCount = (
        await orpc.assignments.create({
          exerciseId: current.value.id,
          patientIds: patients.value.map((patient) => patient.id),
          configuration: configuration.value,
          allowDuplicate: duplicateNames.value.length > 0,
        })
      ).length
    } catch (error) {
      const ids = duplicatePatientIds(error)
      if (ids.length) {
        duplicateNames.value = patients.value.filter((patient) => ids.includes(patient.id)).map((patient) => patient.name)
        saveError.value = `Đã lưu bài tập nhưng chưa giao: ${duplicateNames.value.join(', ')} đang tập bài này. Bấm “Vẫn giao” nếu muốn giao thêm.`
      } else {
        saveError.value = `Đã lưu bài tập nhưng chưa giao được. ${assignErrorMessage(error)}`
      }
      step.value = 'idle'
      return
    }
  }

  step.value = 'idle'
  const saved = `Đã lưu “${current.value.name}”.`
  await router.push({
    name: 'exercises',
    state: { notice: assignedCount ? `${saved} Đã giao cho ${assignedCount} bệnh nhân.` : saved },
  })
}

// create and edit use the same page, reset when the id changes
watch(
  () => route.params.exerciseId,
  (id) => {
    exerciseId.value = id ? String(id) : null
    current.value = null
    loadError.value = null
    name.value = ''
    description.value = ''
    exerciseType.value = 'hand_open_close'
    file.value = null
    fileError.value = ''
    patients.value = []
    duplicateNames.value = []
    configuration.value = defaultConfiguration()
    saveError.value = ''
    void load()
  },
  { immediate: true },
)
const STEP_LABEL = { idle: '', saving: 'Đang lưu bài tập…', uploading: 'Đang tải video lên…', assigning: 'Đang giao bài…' }
</script>

<template>
  <LoadingState v-if="loading" />
  <div v-else-if="loadError" class="card">
    <ErrorState
      :title="notFound ? 'Không tìm thấy bài tập' : undefined"
      :message="notFound ? 'Bài tập không tồn tại hoặc không phải của bạn.' : apiErrorMessage(loadError)"
      :retryable="!notFound"
      @retry="load"
    />
  </div>
  <div v-else-if="isDefault" class="card p-6 text-center">
    <p class="font-medium text-ink">Bài tập mặc định không sửa được</p>
    <p class="mt-1 text-sm text-muted">Hãy tạo một bài tập riêng cùng loại động tác để thêm video và mô tả của bạn.</p>
    <RouterLink :to="{ name: 'exercises' }" class="btn-secondary mt-4">Về thư viện bài tập</RouterLink>
  </div>

  <form v-else class="grid gap-4 lg:grid-cols-5" novalidate @submit.prevent="save">
    <section class="card p-5 lg:col-span-2" aria-labelledby="video-title">
      <h2 id="video-title" class="mb-3 text-sm font-medium text-ink">Video hướng dẫn</h2>
      <div class="aspect-video overflow-hidden rounded-lg bg-sidebar">
        <video v-if="shownVideo" :key="shownVideo" :src="shownVideo" controls playsinline preload="metadata" class="size-full object-contain" @error="onVideoError" />
        <div v-else class="grid size-full place-items-center text-sidebar-text">
          <Hand class="size-10" aria-hidden="true" />
        </div>
      </div>
      <div class="mt-2 flex items-center justify-between gap-2">
        <VideoStatusBadge v-if="!file" :video="current?.referenceVideo ?? null" />
        <template v-else>
          <p class="text-xs text-muted">Video mới: {{ file.name }} ({{ formatFileSize(file.size) }}), tải lên khi bấm Lưu</p>
          <button v-if="!busy" type="button" class="shrink-0 text-xs font-medium text-danger hover:underline" @click="file = null">Bỏ video mới</button>
        </template>
      </div>

      <label
        class="mt-4 flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line px-4 py-5 text-center hover:border-brand-400 hover:bg-brand-50/40 has-focus-visible:outline-2 has-focus-visible:outline-brand-500"
      >
        <UploadCloud class="size-6 text-muted" aria-hidden="true" />
        <span class="text-sm font-medium text-ink">{{ shownVideo ? 'Thay video' : 'Chọn video' }}</span>
        <span class="text-xs text-muted">MP4, tối đa 50 MB</span>
        <input type="file" accept="video/mp4" class="sr-only" :disabled="busy" @change="onFileChosen" />
      </label>
      <p v-if="fileError" role="alert" class="mt-2 text-sm text-danger">{{ fileError }}</p>
    </section>

    <div class="grid content-start gap-4 lg:col-span-3">
      <section class="card grid gap-4 p-5" aria-label="Thông tin bài tập">
        <div>
          <label for="exercise-name" class="mb-1.5 block text-sm font-medium text-ink">Tên bài tập <span class="text-danger">*</span></label>
          <input
            id="exercise-name"
            v-model="name"
            maxlength="100"
            autocomplete="off"
            required
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
            :aria-invalid="!nameValid && name.length > 0"
          />
        </div>

        <div>
          <label for="exercise-type" class="mb-1.5 block text-sm font-medium text-ink">Loại động tác <span class="text-danger">*</span></label>
          <select id="exercise-type" v-model="exerciseType" class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500" aria-describedby="exercise-type-hint">
            <option v-for="type in EXERCISE_TYPES" :key="type" :value="type">{{ EXERCISE_TYPE_LABEL[type] }}</option>
          </select>
          <p id="exercise-type-hint" class="mt-1.5 text-xs text-muted">
            {{ EXERCISE_TYPE_HINT[exerciseType] }} Quy tắc đánh giá lấy theo cấu hình có sẵn của loại động tác này.
          </p>
        </div>

        <div>
          <label for="exercise-description" class="mb-1.5 block text-sm font-medium text-ink">Hướng dẫn thực hiện</label>
          <textarea
            id="exercise-description"
            v-model="description"
            rows="3"
            maxlength="2000"
            placeholder="Ví dụ: Mở hết bàn tay rồi nắm lại thành nắm đấm. Lặp lại chậm rãi."
            class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink focus:border-brand-500"
          />
        </div>
      </section>

      <section class="card grid gap-4 p-5" aria-labelledby="assign-title">
        <div>
          <h2 id="assign-title" class="font-medium text-ink">Giao cho bệnh nhân <span class="text-sm font-normal text-muted">(không bắt buộc)</span></h2>
          <p class="text-xs text-muted">Thông số dưới đây áp dụng cho các bệnh nhân được chọn. Có thể giao sau từ thư viện bài tập.</p>
        </div>
        <PatientPicker v-model="patients" />
        <AssignmentConfigFields v-model="configuration" />
      </section>

      <div class="card flex flex-col gap-3 p-4">
        <div v-if="step === 'uploading'" aria-live="polite">
          <div class="mb-1 flex items-center justify-between gap-2">
            <p class="text-sm text-muted">{{ STEP_LABEL.uploading }}</p>
            <button type="button" class="text-sm font-medium text-danger hover:underline" @click="stopUpload">Dừng tải</button>
          </div>
          <ProgressBar :value="uploadRatio" label="Tiến độ tải video" />
        </div>
        <p v-else-if="busy" class="text-sm text-muted" aria-live="polite">{{ STEP_LABEL[step] }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <p v-else-if="problem && name.length > 0" class="text-sm text-muted">{{ problem }}</p>

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <RouterLink :to="{ name: 'exercises' }" class="btn-secondary" :class="{ 'pointer-events-none opacity-50': busy }">Hủy</RouterLink>
          <button type="submit" class="btn-primary" :disabled="Boolean(problem) || busy">
            <component :is="patients.length ? Send : Save" class="size-4" aria-hidden="true" />
            {{ duplicateNames.length ? 'Vẫn giao' : patients.length ? `Lưu & giao cho ${patients.length} bệnh nhân` : 'Lưu bài tập' }}
          </button>
        </div>
      </div>
    </div>
  </form>
</template>
