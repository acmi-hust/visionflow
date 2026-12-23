<script setup lang="ts">
import { Wifi, WifiOff } from 'lucide-vue-next'
import { onMounted, onUnmounted, ref } from 'vue'

/*
 * BRD §6.1 Reliability: tell the user when the connection drops, instead of leaving
 * buttons that silently fail. After it comes back, "Đã có mạng trở lại" shows for 3 s.
 */
const online = ref(navigator.onLine)
const justReconnected = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | undefined

function onOffline() {
  clearTimeout(hideTimer)
  online.value = false
  justReconnected.value = false
}

function onOnline() {
  online.value = true
  justReconnected.value = true
  hideTimer = setTimeout(() => (justReconnected.value = false), 3000)
}

onMounted(() => {
  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)
})

onUnmounted(() => {
  clearTimeout(hideTimer)
  window.removeEventListener('offline', onOffline)
  window.removeEventListener('online', onOnline)
})
</script>

<template>
  <div role="status" aria-live="polite">
    <p v-if="!online" class="flex items-center justify-center gap-2 bg-danger px-4 py-2 text-sm font-medium text-white">
      <WifiOff class="size-4 shrink-0" aria-hidden="true" />
      Mất kết nối mạng. Một số chức năng tạm thời không dùng được.
    </p>
    <p v-else-if="justReconnected" class="flex items-center justify-center gap-2 bg-success px-4 py-2 text-sm font-medium text-white">
      <Wifi class="size-4 shrink-0" aria-hidden="true" />
      Đã có mạng trở lại.
    </p>
  </div>
</template>
