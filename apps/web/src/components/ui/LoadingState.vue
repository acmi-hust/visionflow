<script setup lang="ts">
import { LoaderCircle } from 'lucide-vue-next'

withDefaults(defineProps<{ label?: string }>(), { label: 'Đang tải…' })
</script>

<!-- Shown while data loads. role="status" makes screen readers announce it. -->
<template>
  <div role="status" aria-live="polite" class="flex flex-col items-center justify-center gap-3 px-4 py-12 text-muted">
    <LoaderCircle class="size-7 animate-spin text-brand-500" aria-hidden="true" />
    <p class="text-sm">{{ label }}</p>
  </div>
</template>
