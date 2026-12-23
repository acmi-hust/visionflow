<script setup lang="ts">
import { RotateCw, TriangleAlert } from 'lucide-vue-next'

withDefaults(defineProps<{ title?: string; message?: string; retryable?: boolean }>(), {
  title: 'Không tải được dữ liệu',
  message: 'Vui lòng kiểm tra kết nối mạng rồi thử lại.',
  retryable: true,
})
defineEmits<{ retry: [] }>()
</script>

<!--
  Shown when a request fails. Keep `message` generic: never show raw server errors,
  they can contain internal details.
-->
<template>
  <div role="alert" class="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
    <div class="grid size-12 place-items-center rounded-full bg-danger-soft text-danger">
      <TriangleAlert class="size-6" aria-hidden="true" />
    </div>
    <div>
      <p class="font-medium text-ink">{{ title }}</p>
      <p class="mt-1 max-w-sm text-sm text-muted">{{ message }}</p>
    </div>
    <button v-if="retryable" type="button" class="btn-secondary" @click="$emit('retry')">
      <RotateCw class="size-4" aria-hidden="true" />
      Thử lại
    </button>
  </div>
</template>
