<script setup lang="ts">
import type { User } from '@visionflow/shared'
import { ChevronDown, LogOut } from 'lucide-vue-next'
import { onUnmounted, ref, watch } from 'vue'
import { ROLE_LABEL } from '../../config/navigation'
import { initials } from '../../lib/initials'

defineProps<{ user: User }>()
const emit = defineEmits<{ logout: [] }>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)

function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}

// Listen only while open: a click outside or Esc closes the menu.
watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeydown)
  } else {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeydown)
  }
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})

function logout() {
  open.value = false
  emit('logout')
}
</script>

<!-- Top-right account menu, as in the mockup: avatar, name, role and a dropdown. -->
<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="flex min-h-11 items-center gap-3 rounded-lg py-1 pr-1 pl-1 hover:bg-canvas sm:pr-2"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="grid size-9 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
        {{ initials(user.name) }}
      </span>
      <span class="hidden text-left leading-tight sm:block">
        <span class="block text-sm font-medium text-ink">{{ user.name }}</span>
        <span class="block text-xs text-muted">{{ ROLE_LABEL[user.role] }}</span>
      </span>
      <ChevronDown class="hidden size-4 text-muted transition-transform sm:block" :class="{ 'rotate-180': open }" aria-hidden="true" />
    </button>

    <Transition
      enter-from-class="opacity-0 -translate-y-1"
      leave-to-class="opacity-0 -translate-y-1"
      enter-active-class="transition duration-150"
      leave-active-class="transition duration-100"
    >
      <div v-if="open" role="menu" class="card absolute right-0 z-40 mt-2 w-64 overflow-hidden p-1">
        <div class="border-b border-line px-3 py-3">
          <p class="truncate text-sm font-medium text-ink">{{ user.name }}</p>
          <p class="truncate text-xs text-muted">{{ user.email }}</p>
        </div>
        <button
          type="button"
          role="menuitem"
          class="mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm text-danger hover:bg-danger-soft"
          @click="logout"
        >
          <LogOut class="size-4" aria-hidden="true" /> Đăng xuất
        </button>
      </div>
    </Transition>
  </div>
</template>
