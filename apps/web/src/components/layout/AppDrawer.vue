<script setup lang="ts">
import type { User } from '@visionflow/shared'
import { X } from 'lucide-vue-next'
import { nextTick, onUnmounted, ref, watch } from 'vue'
import type { NavItem } from '../../config/navigation'
import BrandMark from './BrandMark.vue'
import NavLinks from './NavLinks.vue'
import UserCard from './UserCard.vue'

const open = defineModel<boolean>('open', { required: true })
defineProps<{ items: NavItem[]; user: User }>()
defineEmits<{ logout: [] }>()

const panel = ref<HTMLElement | null>(null)
let returnFocusTo: HTMLElement | null = null

function close() {
  open.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}

watch(open, async (isOpen) => {
  // Stop the page behind from scrolling while the drawer is open.
  document.body.style.overflow = isOpen ? 'hidden' : ''
  if (isOpen) {
    returnFocusTo = document.activeElement as HTMLElement | null
    document.addEventListener('keydown', onKeydown)
    await nextTick()
    panel.value?.focus()
  } else {
    document.removeEventListener('keydown', onKeydown)
    returnFocusTo?.focus()
  }
})

onUnmounted(() => {
  document.body.style.overflow = ''
  document.removeEventListener('keydown', onKeydown)
})
</script>

<!-- Mobile side menu with every item, the user and logout. Closes on Esc or a tap outside. -->
<template>
  <Teleport to="body">
    <Transition
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-200"
    >
      <div v-if="open" class="fixed inset-0 z-40 bg-ink/50 lg:hidden" aria-hidden="true" @click="close" />
    </Transition>
    <Transition
      enter-from-class="-translate-x-full"
      leave-to-class="-translate-x-full"
      enter-active-class="transition-transform duration-200 ease-out"
      leave-active-class="transition-transform duration-200 ease-in"
    >
      <div
        v-if="open"
        ref="panel"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabindex="-1"
        class="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] outline-none lg:hidden"
      >
        <div class="flex items-center justify-between">
          <BrandMark class="px-2" />
          <button
            type="button"
            class="grid size-11 place-items-center rounded-lg text-sidebar-text hover:bg-sidebar-hover hover:text-white"
            aria-label="Đóng menu"
            @click="close"
          >
            <X class="size-6" aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Menu" class="mt-6 flex-1 overflow-y-auto">
          <NavLinks :items="items" />
        </nav>
        <div class="border-t border-sidebar-border pt-3">
          <UserCard :user="user" @logout="$emit('logout')" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
