<script setup lang="ts">
import { ChevronLeft, ChevronRight, Search, Users } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import { apiErrorMessage } from '../../lib/apiError'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import PatientList from './components/PatientList.vue'

// Issue #12: the doctor's patients, with search and pages.
const PAGE_SIZE = 20
const route = useRoute()
const router = useRouter()

// Search text and page live in the URL (?q=&page=), so Back returns to the same list.
const search = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''))
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const searchInput = ref(search.value)

const patients = useAsyncData(() =>
  orpc.patients.listMine({ search: search.value || undefined, page: page.value, pageSize: PAGE_SIZE }),
)
watch([search, page], () => patients.reload())

let typingTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (text) => {
  clearTimeout(typingTimer)
  // Wait until the user stops typing for 300 ms instead of calling the API on every key.
  typingTimer = setTimeout(() => {
    void router.replace({ query: { ...route.query, q: text.trim() || undefined, page: undefined } })
  }, 300)
})

const totalPages = computed(() => Math.max(1, Math.ceil((patients.data.value?.total ?? 0) / PAGE_SIZE)))

function goToPage(target: number) {
  void router.push({ query: { ...route.query, page: target > 1 ? String(target) : undefined } })
}
</script>

<template>
  <PageHeader title="Bệnh nhân" description="Bệnh nhân được quản trị viên gán cho bạn phụ trách" />

  <div class="card">
    <div class="border-b border-line p-4">
      <label class="relative block sm:max-w-sm">
        <span class="sr-only">Tìm bệnh nhân</span>
        <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          v-model="searchInput"
          type="search"
          placeholder="Tìm theo tên hoặc email"
          maxlength="100"
          class="min-h-11 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-muted focus:border-brand-500"
        />
      </label>
    </div>

    <LoadingState v-if="patients.loading.value && !patients.data.value" />
    <ErrorState v-else-if="patients.error.value" :message="apiErrorMessage(patients.error.value)" @retry="patients.reload" />
    <EmptyState
      v-else-if="patients.data.value?.items.length === 0 && search"
      :icon="Search"
      title="Không tìm thấy bệnh nhân"
      :description="`Không có bệnh nhân nào khớp với “${search}”.`"
    />
    <EmptyState
      v-else-if="patients.data.value?.items.length === 0"
      :icon="Users"
      title="Chưa có bệnh nhân"
      description="Quản trị viên sẽ gán bệnh nhân cho bạn."
    />
    <template v-else-if="patients.data.value">
      <PatientList :patients="patients.data.value.items" :class="{ 'opacity-60': patients.loading.value }" />

      <nav
        v-if="totalPages > 1"
        aria-label="Phân trang"
        class="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm"
      >
        <span class="text-muted">Trang {{ page }} / {{ totalPages }} · {{ patients.data.value.total }} bệnh nhân</span>
        <div class="flex gap-2">
          <button type="button" class="btn-secondary px-3" :disabled="page <= 1" aria-label="Trang trước" @click="goToPage(page - 1)">
            <ChevronLeft class="size-4" aria-hidden="true" />
          </button>
          <button type="button" class="btn-secondary px-3" :disabled="page >= totalPages" aria-label="Trang sau" @click="goToPage(page + 1)">
            <ChevronRight class="size-4" aria-hidden="true" />
          </button>
        </div>
      </nav>
    </template>
  </div>
</template>
