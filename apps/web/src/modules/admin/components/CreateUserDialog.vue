<script setup lang="ts">
import type { AdminUserItem, DoctorOption, UserRole } from '@visionflow/shared'
import { Eye, EyeOff, UserPlus, X } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { apiErrorCode, apiErrorMessage } from '../../../lib/apiError'
import { orpc } from '../../../lib/orpc'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ doctors: DoctorOption[] }>()
const emit = defineEmits<{ created: [user: AdminUserItem] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const name = ref('')
const email = ref('')
const password = ref('')
const showPassword = ref(false)
const role = ref<UserRole>('patient')
const assignedDoctorId = ref<string>('')
const submitting = ref(false)
const errorMessage = ref('')

function reset() {
  name.value = ''
  email.value = ''
  password.value = ''
  showPassword.value = false
  role.value = 'patient'
  assignedDoctorId.value = ''
  errorMessage.value = ''
}

watch(open, (isOpen) => {
  const el = dialog.value
  if (!el) return
  if (isOpen) {
    reset()
    if (!el.open) el.showModal()
  } else if (el.open) {
    el.close()
  }
})

watch(role, (nextRole) => {
  if (nextRole !== 'patient') assignedDoctorId.value = ''
})

const validationProblem = computed(() => {
  if (!name.value.trim()) return 'Nhập họ tên.'
  if (!email.value.trim() || !email.value.includes('@')) return 'Nhập email hợp lệ.'
  if (password.value.length < 8) return 'Mật khẩu tối thiểu 8 ký tự.'
  return null
})

function close() {
  if (submitting.value) return
  open.value = false
}

async function submit() {
  if (validationProblem.value || submitting.value) return
  submitting.value = true
  errorMessage.value = ''
  try {
    const created = await orpc.admin.createUser({
      name: name.value.trim(),
      email: email.value.trim().toLowerCase(),
      password: password.value,
      role: role.value,
      assignedDoctorId: role.value === 'patient' && assignedDoctorId.value ? assignedDoctorId.value : null,
    })
    open.value = false
    emit('created', created)
  } catch (error) {
    errorMessage.value =
      apiErrorCode(error) === 'CONFLICT' ? 'Email này đã tồn tại trong hệ thống.' : apiErrorMessage(error)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-card backdrop:bg-sidebar/50"
    aria-labelledby="create-user-title"
    @cancel.prevent="close"
  >
    <form class="p-6" novalidate @submit.prevent="submit">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 id="create-user-title" class="text-lg font-semibold text-ink">Tạo tài khoản mới</h2>
          <p class="mt-0.5 text-sm text-muted">Cấp tài khoản cho bác sĩ, bệnh nhân hoặc quản trị viên.</p>
        </div>
        <button
          type="button"
          class="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
          aria-label="Đóng"
          @click="close"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div class="mt-5 grid gap-4">
        <div>
          <label for="new-user-name" class="mb-1.5 block text-sm font-medium text-ink">
            Họ tên <span class="text-danger">*</span>
          </label>
          <input
            id="new-user-name"
            v-model="name"
            maxlength="100"
            required
            placeholder="Ví dụ: Nguyễn Văn A"
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
          />
        </div>

        <div>
          <label for="new-user-email" class="mb-1.5 block text-sm font-medium text-ink">
            Email <span class="text-danger">*</span>
          </label>
          <input
            id="new-user-email"
            v-model="email"
            type="email"
            autocomplete="off"
            required
            placeholder="ten@visionflow.local"
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
          />
        </div>

        <div>
          <label for="new-user-password" class="mb-1.5 block text-sm font-medium text-ink">
            Mật khẩu <span class="text-danger">*</span>
          </label>
          <div class="relative">
            <input
              id="new-user-password"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="new-password"
              minlength="8"
              required
              placeholder="Tối thiểu 8 ký tự"
              class="min-h-11 w-full rounded-lg border border-line bg-surface py-2 pr-11 pl-3 text-ink focus:border-brand-500"
            />
            <button
              type="button"
              class="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"
              :aria-label="showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"
              @click="showPassword = !showPassword"
            >
              <EyeOff v-if="showPassword" class="size-4" aria-hidden="true" />
              <Eye v-else class="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div>
          <label for="new-user-role" class="mb-1.5 block text-sm font-medium text-ink">
            Vai trò <span class="text-danger">*</span>
          </label>
          <select
            id="new-user-role"
            v-model="role"
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
          >
            <option value="patient">Bệnh nhân</option>
            <option value="doctor">Bác sĩ</option>
            <option value="admin">Quản trị viên</option>
          </select>
        </div>

        <div v-if="role === 'patient'">
          <label for="new-user-doctor" class="mb-1.5 block text-sm font-medium text-ink">
            Bác sĩ phụ trách <span class="font-normal text-muted">(không bắt buộc)</span>
          </label>
          <select
            id="new-user-doctor"
            v-model="assignedDoctorId"
            class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
          >
            <option value="">Chưa gán bác sĩ</option>
            <option v-for="doctor in props.doctors" :key="doctor.id" :value="doctor.id">
              {{ doctor.name }} ({{ doctor.email }})
            </option>
          </select>
        </div>

        <p v-if="errorMessage" role="alert" class="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {{ errorMessage }}
        </p>
      </div>

      <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" class="btn-secondary" :disabled="submitting" @click="close">Hủy</button>
        <button type="submit" class="btn-primary" :disabled="Boolean(validationProblem) || submitting">
          <UserPlus class="size-4" aria-hidden="true" />
          {{ submitting ? 'Đang tạo…' : 'Tạo tài khoản' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
