<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { NAV_BY_ROLE, PAGE_DESCRIPTION } from '../../config/navigation'
import { useAuthStore } from '../../stores/auth'
import AppBottomNav from './AppBottomNav.vue'
import AppDrawer from './AppDrawer.vue'
import AppSidebar from './AppSidebar.vue'
import AppTopbar from './AppTopbar.vue'
import OfflineBanner from './OfflineBanner.vue'

/** focus: camera screens (Pre-session, Live Studio). No bottom bar on mobile, so a stray tap cannot leave the session. */
const props = withDefaults(defineProps<{ focus?: boolean }>(), { focus: false })

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const items = computed(() => (auth.role ? NAV_BY_ROLE[auth.role] : []))
const drawerOpen = ref(false)

const description = computed(() => (typeof route.name === 'string' ? PAGE_DESCRIPTION[route.name] : undefined))
/** Breadcrumb parent: the menu item a sub-page belongs to (route meta `nav`). */
const parent = computed(() => {
  const item = items.value.find((entry) => entry.to === route.meta.nav)
  return item ? { label: item.label, to: item.to } : undefined
})

// Close the drawer when a menu item opens another page.
watch(() => route.fullPath, () => (drawerOpen.value = false))

async function logout() {
  drawerOpen.value = false
  await auth.logout()
  await router.push({ name: 'login' })
}
</script>

<!--
  Layout of every logged-in page.
  Desktop (lg, 1024px and up): sidebar on the left.
  Mobile and tablet: top bar with a menu button, and a bottom tab bar (hidden in focus mode).
-->
<template>
  <div v-if="auth.user" class="min-h-dvh lg:flex">
    <AppSidebar class="hidden lg:flex" :items="items" :user="auth.user" @logout="logout" />

    <div class="flex min-w-0 flex-1 flex-col">
      <div class="sticky top-0 z-20">
        <OfflineBanner />
        <AppTopbar
          :title="route.meta.title ?? 'VisionFlow'"
          :description="description"
          :parent="parent"
          :user="auth.user"
          @open-menu="drawerOpen = true"
          @logout="logout"
        />
      </div>
      <!-- Bottom padding keeps content clear of the bottom tab bar on mobile. -->
      <main
        class="w-full max-w-7xl flex-1 px-4 pt-5 sm:px-6 lg:px-8 lg:pb-8"
        :class="props.focus ? 'pb-[calc(1.25rem+env(safe-area-inset-bottom))]' : 'pb-[calc(5rem+env(safe-area-inset-bottom))]'"
      >
        <RouterView />
      </main>
    </div>

    <AppBottomNav v-if="!props.focus" class="lg:hidden" :items="items" @more="drawerOpen = true" />
    <AppDrawer v-model:open="drawerOpen" :items="items" :user="auth.user" @logout="logout" />
  </div>
</template>
