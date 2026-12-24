<script setup lang="ts">
import type { PatientSummary } from '@visionflow/shared'
import { Check, Search, X } from 'lucide-vue-next'
import { onUnmounted, ref, useId, watch } from 'vue'
import { apiErrorMessage } from '../../../lib/apiError'
import { orpc } from '../../../lib/orpc'
import { useAsyncData } from '../../../lib/useAsyncData'

type Picked = Pick<PatientSummary, 'id' | 'name' | 'email'>

const picked = defineModel<Picked[]>({ required: true })
const id = useId()

const search = ref('')
const query = ref('')
const results = useAsyncData(() => orpc.patients.listMine({ search: query.value || undefined, pageSize: 50 }))

let typingTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (text) => {
  clearTimeout(typingTimer)
  typingTimer = setTimeout(() => {
    query.value = text.trim()
    void results.reload()
  }, 300)
})
onUnmounted(() => clearTimeout(typingTimer))

function isPicked(patientId: string) {
  return picked.value.some((patient) => patient.id === patientId)
}

function toggle(patient: Picked) {
  picked.value = isPicked(patient.id)
    ? picked.value.filter((item) => item.id !== patient.id)
    : [...picked.value, { id: patient.id, name: patient.name, email: patient.email }]
}
</script>

<template>
  <div>
    <ul v-if="picked.length" class="mb-2 flex flex-wrap gap-2" aria-label="Bệnh nhân đã chọn">
      <li v-for="patient in picked" :key="patient.id" class="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pr-1 pl-3 text-sm text-brand-800">
        {{ patient.name }}
        <button
          type="button"
          class="grid size-7 place-items-center rounded-full hover:bg-brand-100"
          :aria-label="`Bỏ chọn ${patient.name}`"
          @click="toggle(patient)"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <div class="rounded-lg border border-line">
      <label :for="`${id}-search`" class="sr-only">Tìm bệnh nhân</label>
      <div class="relative border-b border-line">
        <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          :id="`${id}-search`"
          v-model="search"
          type="search"
          maxlength="100"
          autocomplete="off"
          placeholder="Tìm theo tên hoặc email"
          class="min-h-11 w-full rounded-t-lg bg-surface py-2 pr-3 pl-9 text-ink"
        />
      </div>

      <p v-if="results.loading.value && !results.data.value" class="px-3 py-4 text-sm text-muted">Đang tải…</p>
      <p v-else-if="results.error.value" role="alert" class="px-3 py-4 text-sm text-danger">
        {{ apiErrorMessage(results.error.value) }}
        <button type="button" class="ml-1 font-medium underline" @click="results.reload">Thử lại</button>
      </p>
      <p v-else-if="results.data.value?.items.length === 0" class="px-3 py-4 text-sm text-muted">
        {{ query ? 'Không tìm thấy bệnh nhân.' : 'Bạn chưa phụ trách bệnh nhân nào.' }}
      </p>
      <ul v-else class="max-h-56 overflow-y-auto py-1">
        <li v-for="patient in results.data.value?.items" :key="patient.id">
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-canvas"
            :aria-pressed="isPicked(patient.id)"
            @click="toggle(patient)"
          >
            <span
              class="grid size-5 shrink-0 place-items-center rounded border"
              :class="isPicked(patient.id) ? 'border-brand-500 bg-brand-500 text-white' : 'border-line'"
            >
              <Check v-if="isPicked(patient.id)" class="size-3.5" aria-hidden="true" />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium text-ink">{{ patient.name }}</span>
              <span class="block truncate text-xs text-muted">{{ patient.email }}</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
