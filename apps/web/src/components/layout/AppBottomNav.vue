<script setup lang="ts">
import { Ellipsis } from 'lucide-vue-next'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { isNavActive, MOBILE_TAB_COUNT, type NavItem } from '../../config/navigation'

const props = defineProps<{ items: NavItem[] }>()
defineEmits<{ more: [] }>()
const route = useRoute()

/** With more items than tabs, the last tab becomes "Thêm" and opens the drawer. */
const hasMore = computed(() => props.items.length > MOBILE_TAB_COUNT)
const tabs = computed(() => (hasMore.value ? props.items.slice(0, MOBILE_TAB_COUNT - 1) : props.items))
/** Highlight "Thêm" when the current page is one of the items hidden inside it. */
const moreActive = computed(() =>
  props.items.slice(tabs.value.length).some((item) => isNavActive(item, route)),
)
</script>

<!-- Mobile and tablet (below lg). Padding keeps the tabs above the iPhone home bar. -->
<template>
  <nav
    aria-label="Menu chính"
    class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
  >
    <ul class="mx-auto flex max-w-lg">
      <li v-for="item in tabs" :key="item.to" class="flex-1">
        <RouterLink v-slot="{ href, navigate }" :to="{ name: item.to }" custom>
          <a
            :href="href"
            :aria-current="isNavActive(item, route) ? 'page' : undefined"
            class="flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium"
            :class="isNavActive(item, route) ? 'text-brand-600' : 'text-muted'"
            @click="navigate"
          >
            <component :is="item.icon" class="size-6" aria-hidden="true" />
            <span class="max-w-full truncate">{{ item.label }}</span>
          </a>
        </RouterLink>
      </li>
      <li v-if="hasMore" class="flex-1">
        <button
          type="button"
          class="flex min-h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium"
          :class="moreActive ? 'text-brand-600' : 'text-muted'"
          :aria-current="moreActive ? 'page' : undefined"
          @click="$emit('more')"
        >
          <Ellipsis class="size-6" aria-hidden="true" />
          Thêm
        </button>
      </li>
    </ul>
  </nav>
</template>
