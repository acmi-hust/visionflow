<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../../components/ui/PageHeader.vue'
import { PAGE_DESCRIPTION } from '../../config/navigation'

const route = useRoute()
const description = computed(() => (typeof route.name === 'string' ? PAGE_DESCRIPTION[route.name] : undefined))
</script>

<!-- Temporary page for routes whose issue is not done yet. Replace it in the router. -->
<template>
  <PageHeader :title="route.meta.title ?? 'VisionFlow'" :description="description" />
  <div class="card relative overflow-hidden">
    <!-- Faded outline of a future page: decoration only. -->
    <div class="pointer-events-none space-y-4 p-6 opacity-60 blur-[1px] select-none" aria-hidden="true">
      <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div v-for="n in 4" :key="n" class="h-20 rounded-xl bg-canvas" />
      </div>
      <div class="h-40 rounded-xl bg-canvas" />
      <div v-for="n in 3" :key="n" class="flex items-center gap-3">
        <div class="size-9 rounded-full bg-canvas" />
        <div class="h-3 flex-1 rounded bg-canvas" />
        <div class="h-3 w-24 rounded bg-canvas" />
      </div>
    </div>
    <div class="absolute inset-0 grid place-items-center bg-surface/40 p-6">
      <div class="flex max-w-sm flex-col items-center gap-3 rounded-card border border-line bg-surface px-6 py-5 text-center shadow-card">
        <div class="grid size-12 place-items-center rounded-full bg-brand-50 text-brand-600">
          <Sparkles class="size-6" aria-hidden="true" />
        </div>
        <p class="font-semibold text-ink">Chức năng đang được phát triển</p>
        <p class="text-sm text-muted">Trang này sẽ có trong các bản cập nhật tới của VisionFlow.</p>
      </div>
    </div>
  </div>
</template>
