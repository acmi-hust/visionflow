<script setup lang="ts">
import type { Health } from '@visionflow/shared'
import { onMounted, ref } from 'vue'
import { orpc } from '../../lib/orpc'

// Reference example: load data from the API and show loading, error and success states.
const health = ref<Health | null>(null)
const errorMessage = ref('')

onMounted(async () => {
  try {
    health.value = await orpc.health.check()
  } catch {
    errorMessage.value = 'Cannot reach the API. Is it running?'
  }
})
</script>

<template>
  <h1 class="mb-4 text-2xl font-semibold">System status</h1>

  <p v-if="errorMessage" class="text-red-700">{{ errorMessage }}</p>
  <p v-else-if="!health" class="text-slate-600">Loading…</p>
  <ul v-else class="space-y-1">
    <li>API: {{ health.status }}</li>
    <li>MongoDB: {{ health.mongodb }}</li>
    <li>Redis: {{ health.redis }}</li>
  </ul>
</template>
