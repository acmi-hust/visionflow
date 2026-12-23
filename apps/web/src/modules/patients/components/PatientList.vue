<script setup lang="ts">
import type { PatientSummary } from '@visionflow/shared'
import { ChevronRight } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import ProgressBar from '../../../components/ui/ProgressBar.vue'
import { formatDateTime } from '../../../lib/format'
import { initials } from '../../../lib/initials'

defineProps<{ patients: PatientSummary[] }>()
</script>

<!-- "My Patients": a table on desktop (md and up), a card list on mobile. -->
<template>
  <table class="hidden w-full text-left text-sm md:table">
    <thead class="border-b border-line text-xs text-muted">
      <tr>
        <th scope="col" class="py-3 pr-4 pl-5 font-medium">Bệnh nhân</th>
        <th scope="col" class="px-4 py-3 font-medium">Bài đang tập</th>
        <th scope="col" class="px-4 py-3 font-medium">Buổi tập gần nhất</th>
        <th scope="col" class="w-56 px-4 py-3 font-medium">Hoàn thành</th>
        <th scope="col" class="py-3 pr-5"><span class="sr-only">Xem</span></th>
      </tr>
    </thead>
    <tbody class="divide-y divide-line">
      <tr v-for="patient in patients" :key="patient.id" class="hover:bg-canvas">
        <td class="py-3 pr-4 pl-5">
          <div class="flex items-center gap-3">
            <span class="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">
              {{ initials(patient.name) }}
            </span>
            <div class="min-w-0">
              <p class="truncate font-medium text-ink">{{ patient.name }}</p>
              <p class="truncate text-xs text-muted">{{ patient.email }}</p>
            </div>
          </div>
        </td>
        <td class="px-4 py-3 text-ink tabular-nums">{{ patient.activeAssignmentCount }}</td>
        <td class="px-4 py-3 text-muted">
          {{ patient.lastSessionAt ? formatDateTime(patient.lastSessionAt) : 'Chưa tập' }}
        </td>
        <td class="px-4 py-3"><ProgressBar :value="patient.completionRate" /></td>
        <td class="py-3 pr-5 text-right">
          <RouterLink
            :to="{ name: 'patient-detail', params: { patientId: patient.id } }"
            class="font-medium text-brand-700 hover:underline"
          >
            Xem<span class="sr-only"> hồ sơ {{ patient.name }}</span>
          </RouterLink>
        </td>
      </tr>
    </tbody>
  </table>

  <ul class="divide-y divide-line md:hidden">
    <li v-for="patient in patients" :key="patient.id">
      <RouterLink
        :to="{ name: 'patient-detail', params: { patientId: patient.id } }"
        class="flex items-center gap-3 px-4 py-3 active:bg-canvas"
      >
        <span class="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
          {{ initials(patient.name) }}
        </span>
        <div class="min-w-0 flex-1 space-y-1">
          <p class="truncate font-medium text-ink">{{ patient.name }}</p>
          <p class="text-xs text-muted">
            {{ patient.activeAssignmentCount }} bài đang tập ·
            {{ patient.lastSessionAt ? formatDateTime(patient.lastSessionAt) : 'Chưa tập' }}
          </p>
          <ProgressBar :value="patient.completionRate" />
        </div>
        <ChevronRight class="size-5 shrink-0 text-muted" aria-hidden="true" />
      </RouterLink>
    </li>
  </ul>
</template>
