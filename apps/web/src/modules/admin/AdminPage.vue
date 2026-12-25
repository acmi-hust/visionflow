<script setup lang="ts">
import type { AdminUserItem, UserRole } from '@visionflow/shared'
import { Search, ShieldCheck, Stethoscope, UserPlus, Users, UserX } from 'lucide-vue-next'
import { computed, onUnmounted, ref, watch } from 'vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import StatCard from '../../components/ui/StatCard.vue'
import { ROLE_LABEL } from '../../config/navigation'
import { apiErrorMessage } from '../../lib/apiError'
import { formatDate } from '../../lib/format'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import CreateUserDialog from './components/CreateUserDialog.vue'

type RoleFilter = 'all' | UserRole

const roleFilter = ref<RoleFilter>('all')
const search = ref('')
const query = ref('')
const createOpen = ref(false)
const notice = ref('')
const actionError = ref('')
const savingPatientId = ref<string | null>(null)

const usersData = useAsyncData(() =>
  orpc.admin.listUsers({
    role: roleFilter.value === 'all' ? undefined : roleFilter.value,
    search: query.value || undefined,
    page: 1,
    pageSize: 100,
  }),
)
const doctorsData = useAsyncData(() => orpc.admin.listDoctors())

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    query.value = value.trim()
    void usersData.reload()
  }, 300)
})
onUnmounted(() => clearTimeout(searchTimer))

watch(roleFilter, () => {
  void usersData.reload()
})

const counts = computed(
  () => usersData.data.value?.counts ?? { total: 0, admin: 0, doctor: 0, patient: 0, unassignedPatients: 0 },
)
const doctors = computed(() => doctorsData.data.value ?? [])

const ROLE_TABS: { value: RoleFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'doctor', label: 'Bác sĩ' },
  { value: 'patient', label: 'Bệnh nhân' },
  { value: 'admin', label: 'Quản trị' },
]

const ROLE_BADGE_CLASS: Record<UserRole, string> = {
  admin: 'bg-sidebar/10 text-ink',
  doctor: 'bg-brand-50 text-brand-800',
  patient: 'bg-canvas text-muted',
}

async function onAssignDoctor(patient: AdminUserItem, event: Event) {
  const doctorId = (event.target as HTMLSelectElement).value || null
  if (doctorId === patient.assignedDoctorId) return

  savingPatientId.value = patient.id
  actionError.value = ''
  notice.value = ''
  try {
    const updated = await orpc.admin.assignDoctor({ patientId: patient.id, doctorId })
    notice.value = updated.assignedDoctorName
      ? `Đã gán bác sĩ ${updated.assignedDoctorName} phụ trách ${updated.name}.`
      : `Đã bỏ gán bác sĩ phụ trách cho ${updated.name}.`
    await usersData.reload()
  } catch (error) {
    actionError.value = apiErrorMessage(error)
    await usersData.reload()
  } finally {
    savingPatientId.value = null
  }
}

async function onUserCreated(created: AdminUserItem) {
  actionError.value = ''
  notice.value = `Đã tạo tài khoản ${ROLE_LABEL[created.role].toLowerCase()} “${created.name}”.`
  await Promise.all([usersData.reload(), created.role === 'doctor' ? doctorsData.reload() : Promise.resolve()])
}
</script>

<template>
  <PageHeader title="Quản trị hệ thống" description="Quản lý tài khoản và gán bác sĩ phụ trách bệnh nhân">
    <template #actions>
      <button type="button" class="btn-primary" @click="createOpen = true">
        <UserPlus class="size-4" aria-hidden="true" /> Tạo tài khoản
      </button>
    </template>
  </PageHeader>

  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <StatCard label="Tổng tài khoản" :value="counts.total" :icon="Users" />
    <StatCard label="Bác sĩ" :value="counts.doctor" :icon="Stethoscope" />
    <StatCard label="Bệnh nhân" :value="counts.patient" :icon="ShieldCheck" />
    <StatCard label="Bệnh nhân chưa gán bác sĩ" :value="counts.unassignedPatients" :icon="UserX" />
  </div>

  <p v-if="notice" role="status" class="mt-4 rounded-lg bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
    {{ notice }}
  </p>
  <p v-if="actionError" role="alert" class="mt-4 rounded-lg bg-danger-soft px-4 py-2.5 text-sm text-danger">
    {{ actionError }}
  </p>

  <section class="card mt-6 overflow-hidden" aria-label="Danh sách tài khoản">
    <div class="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Lọc theo vai trò">
        <button
          v-for="tab in ROLE_TABS"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="roleFilter === tab.value"
          class="min-h-9 rounded-lg px-3 text-sm font-medium transition-colors"
          :class="roleFilter === tab.value ? 'bg-brand-600 text-white' : 'bg-canvas text-muted hover:text-ink'"
          @click="roleFilter = tab.value"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="relative sm:w-72">
        <label for="admin-user-search" class="sr-only">Tìm theo tên hoặc email</label>
        <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          id="admin-user-search"
          v-model="search"
          type="search"
          maxlength="100"
          autocomplete="off"
          placeholder="Tìm theo tên hoặc email"
          class="min-h-10 w-full rounded-lg border border-line bg-surface py-1.5 pr-3 pl-9 text-sm text-ink focus:border-brand-500"
        />
      </div>
    </div>

    <LoadingState v-if="usersData.loading.value && !usersData.data.value" />
    <ErrorState
      v-else-if="usersData.error.value"
      :message="apiErrorMessage(usersData.error.value)"
      @retry="usersData.reload"
    />
    <EmptyState
      v-else-if="usersData.data.value?.items.length === 0"
      :icon="Users"
      title="Không có tài khoản phù hợp"
      description="Thử đổi bộ lọc hoặc tạo tài khoản mới."
    />

    <template v-else-if="usersData.data.value">
      <!-- Desktop table -->
      <div class="hidden overflow-x-auto md:block">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-line bg-canvas text-xs font-medium text-muted uppercase">
            <tr>
              <th class="px-4 py-3">Tài khoản</th>
              <th class="px-4 py-3">Vai trò</th>
              <th class="px-4 py-3">Bác sĩ phụ trách</th>
              <th class="px-4 py-3">Ngày tạo</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="user in usersData.data.value.items" :key="user.id" class="hover:bg-canvas/60">
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ user.name }}</p>
                <p class="text-xs text-muted">{{ user.email }}</p>
              </td>
              <td class="px-4 py-3">
                <span class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium" :class="ROLE_BADGE_CLASS[user.role]">
                  {{ ROLE_LABEL[user.role] }}
                </span>
              </td>
              <td class="px-4 py-3">
                <div v-if="user.role === 'patient'" class="flex items-center gap-2">
                  <select
                    :aria-label="`Bác sĩ phụ trách cho ${user.name}`"
                    :value="user.assignedDoctorId ?? ''"
                    :disabled="savingPatientId === user.id"
                    class="min-h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink focus:border-brand-500 disabled:opacity-60"
                    @change="onAssignDoctor(user, $event)"
                  >
                    <option value="">Chưa gán bác sĩ</option>
                    <option v-for="doctor in doctors" :key="doctor.id" :value="doctor.id">
                      {{ doctor.name }}
                    </option>
                  </select>
                  <span v-if="savingPatientId === user.id" class="text-xs text-muted">Đang lưu…</span>
                </div>
                <span v-else class="text-muted">—</span>
              </td>
              <td class="px-4 py-3 text-muted tabular-nums">{{ formatDate(user.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Mobile cards -->
      <ul class="divide-y divide-line md:hidden">
        <li v-for="user in usersData.data.value.items" :key="user.id" class="grid gap-3 p-4">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="truncate font-medium text-ink">{{ user.name }}</p>
              <p class="truncate text-xs text-muted">{{ user.email }}</p>
            </div>
            <span class="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium" :class="ROLE_BADGE_CLASS[user.role]">
              {{ ROLE_LABEL[user.role] }}
            </span>
          </div>

          <div v-if="user.role === 'patient'">
            <label :for="`mobile-doc-${user.id}`" class="mb-1 block text-xs text-muted">Bác sĩ phụ trách</label>
            <select
              :id="`mobile-doc-${user.id}`"
              :value="user.assignedDoctorId ?? ''"
              :disabled="savingPatientId === user.id"
              class="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink focus:border-brand-500 disabled:opacity-60"
              @change="onAssignDoctor(user, $event)"
            >
              <option value="">Chưa gán bác sĩ</option>
              <option v-for="doctor in doctors" :key="doctor.id" :value="doctor.id">
                {{ doctor.name }}
              </option>
            </select>
          </div>

          <p class="text-xs text-muted">Tạo ngày {{ formatDate(user.createdAt) }}</p>
        </li>
      </ul>
    </template>
  </section>

  <CreateUserDialog v-model:open="createOpen" :doctors="doctors" @created="onUserCreated" />
</template>
