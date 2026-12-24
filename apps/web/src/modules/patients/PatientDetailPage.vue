<script setup lang="ts">
import type { PatientAssignment } from '@visionflow/shared'
import { ArrowLeft, Ban, CalendarCheck, ClipboardList, Dumbbell, Gauge, History, Pencil, Send, SlidersHorizontal } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import StatCard from '../../components/ui/StatCard.vue'
import { apiErrorCode, apiErrorMessage } from '../../lib/apiError'
import {
  ASSIGNMENT_STATUS_LABEL,
  EXERCISE_TYPE_LABEL,
  formatDate,
  formatDateTime,
  formatPercent,
  HAND_LABEL,
} from '../../lib/format'
import { initials } from '../../lib/initials'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import EditAssignmentDialog from '../assignments/components/EditAssignmentDialog.vue'
import AssignExerciseDialog from '../exercises/components/AssignExerciseDialog.vue'

// Issue #12: one patient's profile, progress and assigned exercises.
const route = useRoute()
const patientId = computed(() => String(route.params.patientId))
const patient = useAsyncData(() => orpc.patients.getById({ id: patientId.value }))
const notFound = computed(() => apiErrorCode(patient.error.value) === 'NOT_FOUND')

// Rename: the only basic field a doctor may change (email and assignment are admin work, #9).
const editing = ref(false)
const nameInput = ref('')
const saving = ref(false)
const saveError = ref('')
const nameValid = computed(() => nameInput.value.trim().length >= 1 && nameInput.value.trim().length <= 100)

function startEditing() {
  nameInput.value = patient.data.value?.name ?? ''
  saveError.value = ''
  editing.value = true
}

async function saveName() {
  if (!nameValid.value || saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    patient.data.value = await orpc.patients.update({ id: patientId.value, name: nameInput.value.trim() })
    editing.value = false
  } catch (error) {
    saveError.value = apiErrorMessage(error)
  } finally {
    saving.value = false
  }
}

const assignOpen = ref(false)

const selected = ref<PatientAssignment | null>(null)
const editOpen = ref(false)
function startEdit(assignment: PatientAssignment) {
  selected.value = assignment
  editOpen.value = true
}

const cancelOpen = ref(false)
const cancelBusy = ref(false)
const cancelError = ref('')
function startCancel(assignment: PatientAssignment) {
  selected.value = assignment
  cancelError.value = ''
  cancelOpen.value = true
}
async function confirmCancel() {
  if (!selected.value) return
  cancelBusy.value = true
  cancelError.value = ''
  try {
    await orpc.assignments.cancel({ id: selected.value.id })
    cancelOpen.value = false
    await patient.reload()
  } catch (error) {
    cancelError.value = apiErrorMessage(error)
  } finally {
    cancelBusy.value = false
  }
}

const STATUS_CLASS = {
  active: 'bg-brand-50 text-brand-700',
  completed: 'bg-canvas text-muted',
  cancelled: 'bg-danger-soft text-danger',
} as const
</script>

<template>
  <RouterLink :to="{ name: 'patients' }" class="mb-4 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted hover:text-ink">
    <ArrowLeft class="size-4" aria-hidden="true" /> Danh sách bệnh nhân
  </RouterLink>

  <LoadingState v-if="patient.loading.value && !patient.data.value" />
  <div v-else-if="patient.error.value" class="card">
    <ErrorState
      :title="notFound ? 'Không tìm thấy bệnh nhân' : undefined"
      :message="notFound ? 'Bệnh nhân không tồn tại hoặc không do bạn phụ trách.' : apiErrorMessage(patient.error.value)"
      :retryable="!notFound"
      @retry="patient.reload"
    />
  </div>

  <template v-else-if="patient.data.value">
    <section class="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <span class="grid size-14 shrink-0 place-items-center rounded-full bg-brand-100 text-lg font-semibold text-brand-800">
        {{ initials(patient.data.value.name) }}
      </span>

      <form v-if="editing" class="flex flex-1 flex-col gap-2" @submit.prevent="saveName">
        <label for="patient-name" class="text-sm font-medium text-ink">Họ và tên</label>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            id="patient-name"
            v-model="nameInput"
            maxlength="100"
            required
            autocomplete="off"
            class="min-h-11 flex-1 rounded-lg border border-line px-3 text-ink focus:border-brand-500"
            :aria-invalid="!nameValid"
            aria-describedby="patient-name-hint"
          />
          <div class="flex gap-2">
            <button type="submit" class="btn-primary flex-1 sm:flex-none" :disabled="!nameValid || saving">
              {{ saving ? 'Đang lưu…' : 'Lưu' }}
            </button>
            <button type="button" class="btn-secondary flex-1 sm:flex-none" :disabled="saving" @click="editing = false">Hủy</button>
          </div>
        </div>
        <p id="patient-name-hint" class="text-xs" :class="saveError || !nameValid ? 'text-danger' : 'text-muted'">
          {{ saveError || (nameValid ? 'Từ 1 đến 100 ký tự.' : 'Tên không được để trống.') }}
        </p>
      </form>

      <template v-else>
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-xl font-semibold text-ink sm:text-2xl">{{ patient.data.value.name }}</h1>
          <p class="truncate text-sm text-muted">{{ patient.data.value.email }}</p>
          <p class="text-xs text-muted">Tạo tài khoản ngày {{ formatDate(patient.data.value.createdAt) }}</p>
        </div>
        <button type="button" class="btn-secondary self-start sm:self-center" @click="startEditing">
          <Pencil class="size-4" aria-hidden="true" /> Sửa tên
        </button>
      </template>
    </section>

    <section aria-label="Tiến độ" class="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard :icon="ClipboardList" label="Bài đang tập" :value="patient.data.value.activeAssignmentCount" />
      <StatCard :icon="CalendarCheck" label="Phiên đã hoàn thành" :value="patient.data.value.completedSessionCount" />
      <StatCard :icon="Gauge" label="Mức hoàn thành TB" :value="formatPercent(patient.data.value.completionRate)" />
      <StatCard
        :icon="History"
        label="Buổi tập gần nhất"
        :value="patient.data.value.lastSessionAt ? formatDate(patient.data.value.lastSessionAt) : '—'"
      />
    </section>

    <section class="card mt-4">
      <div class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 class="font-semibold text-ink">Bài tập đã giao</h2>
        <button v-if="patient.data.value.assignments.length" type="button" class="btn-secondary" @click="assignOpen = true">
          <Send class="size-4" aria-hidden="true" /> Giao bài tập
        </button>
      </div>
      <EmptyState
        v-if="patient.data.value.assignments.length === 0"
        :icon="Dumbbell"
        title="Chưa giao bài tập nào"
        description="Chọn một bài tập mặc định hoặc bài bạn đã tạo để giao cho bệnh nhân này."
      >
        <button type="button" class="btn-primary" @click="assignOpen = true">
          <Send class="size-4" aria-hidden="true" /> Giao bài tập
        </button>
      </EmptyState>
      <ul v-else class="divide-y divide-line">
        <li
          v-for="assignment in patient.data.value.assignments"
          :key="assignment.id"
          class="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="font-medium text-ink">{{ assignment.exerciseName }}</p>
            <p class="text-sm text-muted">
              {{ EXERCISE_TYPE_LABEL[assignment.exerciseType] }} · {{ HAND_LABEL[assignment.configuration.targetHand] }} ·
              {{ assignment.configuration.repetitions }} lần × {{ assignment.configuration.sets }} hiệp
              <template v-if="assignment.configuration.holdSeconds > 0">
                · giữ {{ assignment.configuration.holdSeconds }} giây
              </template>
            </p>
            <p class="text-xs text-muted">Giao lúc {{ formatDateTime(assignment.createdAt) }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 sm:justify-end">
            <span class="rounded-full px-2.5 py-1 text-xs font-medium" :class="STATUS_CLASS[assignment.status]">
              {{ ASSIGNMENT_STATUS_LABEL[assignment.status] }}
            </span>
            <template v-if="assignment.status === 'active'">
              <button type="button" class="btn-secondary px-3" @click="startEdit(assignment)">
                <SlidersHorizontal class="size-4" aria-hidden="true" /> Sửa thông số
              </button>
              <button type="button" class="btn-secondary px-3 text-danger" @click="startCancel(assignment)">
                <Ban class="size-4" aria-hidden="true" /> Hủy bài
              </button>
            </template>
          </div>
        </li>
      </ul>
    </section>

    <AssignExerciseDialog
      v-model:open="assignOpen"
      :patient="{ id: patient.data.value.id, name: patient.data.value.name, email: patient.data.value.email }"
      @assigned="patient.reload"
    />
    <EditAssignmentDialog v-model:open="editOpen" :assignment="selected" @saved="patient.reload" />
    <ConfirmDialog
      v-model:open="cancelOpen"
      title="Hủy bài tập đã giao?"
      :message="`Bệnh nhân sẽ không còn thấy “${selected?.exerciseName}”. Các phiên đã tập và kết quả vẫn được giữ.`"
      confirm-label="Hủy bài"
      :busy="cancelBusy"
      :error="cancelError"
      @confirm="confirmCancel"
    />
  </template>
</template>
