<script setup lang="ts">
import { ArrowRight, CalendarCheck, ClipboardList, Gauge, Users } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import StatCard from '../../components/ui/StatCard.vue'
import { apiErrorMessage } from '../../lib/apiError'
import { formatPercent } from '../../lib/format'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import CompletionChart from './components/CompletionChart.vue'
import PatientList from './components/PatientList.vue'

// Issue #12, BRD §5 Doctor Dashboard: patients, exercises, history and progress.
const summary = useAsyncData(() => orpc.patients.dashboard())
const recentPatients = useAsyncData(() => orpc.patients.listMine({ page: 1, pageSize: 5 }))
</script>

<template>
  <PageHeader title="Tổng quan" description="Bệnh nhân, bài tập đã giao và tiến độ tập luyện" />

  <LoadingState v-if="summary.loading.value && !summary.data.value" />
  <div v-else-if="summary.error.value" class="card">
    <ErrorState :message="apiErrorMessage(summary.error.value)" @retry="summary.reload" />
  </div>
  <template v-else-if="summary.data.value">
    <section aria-label="Số liệu tổng quan" class="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard :icon="Users" label="Bệnh nhân phụ trách" :value="summary.data.value.patientCount" />
      <StatCard :icon="ClipboardList" label="Bài tập đang giao" :value="summary.data.value.activeAssignmentCount" />
      <StatCard :icon="CalendarCheck" label="Phiên tập (7 ngày)" :value="summary.data.value.completedSessionsLast7Days" />
      <StatCard
        :icon="Gauge"
        label="Mức hoàn thành TB"
        :value="formatPercent(summary.data.value.averageCompletionRate)"
      />
    </section>

    <section class="card mt-4 p-5">
      <h2 class="font-semibold text-ink">Mức hoàn thành 7 ngày qua</h2>
      <p class="mb-4 text-sm text-muted">Trung bình số lần đã tập so với số lần được giao, theo ngày</p>
      <CompletionChart :days="summary.data.value.completionByDay" />
    </section>
  </template>

  <section class="card mt-4">
    <div class="flex items-center justify-between px-5 pt-4 pb-2">
      <h2 class="font-semibold text-ink">Bệnh nhân của tôi</h2>
      <RouterLink :to="{ name: 'patients' }" class="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
        Xem tất cả <ArrowRight class="size-4" aria-hidden="true" />
      </RouterLink>
    </div>
    <LoadingState v-if="recentPatients.loading.value && !recentPatients.data.value" />
    <ErrorState
      v-else-if="recentPatients.error.value"
      :message="apiErrorMessage(recentPatients.error.value)"
      @retry="recentPatients.reload"
    />
    <EmptyState
      v-else-if="recentPatients.data.value?.items.length === 0"
      :icon="Users"
      title="Chưa có bệnh nhân"
      description="Quản trị viên sẽ gán bệnh nhân cho bạn."
    />
    <PatientList v-else-if="recentPatients.data.value" :patients="recentPatients.data.value.items" />
  </section>
</template>
