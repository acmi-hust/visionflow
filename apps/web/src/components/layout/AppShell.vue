<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { NAV_BY_ROLE } from '../../config/navigation'
import { useAuthStore } from '../../stores/auth'
import AppBottomNav from './AppBottomNav.vue'
import AppDrawer from './AppDrawer.vue'
import AppSidebar from './AppSidebar.vue'
import AppTopbar from './AppTopbar.vue'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const items = computed(() => (auth.role ? NAV_BY_ROLE[auth.role] : []))
const drawerOpen = ref(false)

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
  Mobile and tablet: top bar with a menu button, and a bottom tab bar.
-->
<template>
  <div v-if="auth.user" class="min-h-dvh lg:flex">
    <AppSidebar class="hidden lg:flex" :items="items" :user="auth.user" @logout="logout" />

    <div class="flex min-w-0 flex-1 flex-col">
      <AppTopbar :title="route.meta.title ?? 'VisionFlow'" :user="auth.user" @open-menu="drawerOpen = true" />
      <!-- Bottom padding keeps content clear of the bottom tab bar on mobile. -->
      <main class="w-full max-w-7xl flex-1 px-4 pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-8">
        <RouterView />
      </main>
    </div>

    <AppBottomNav class="lg:hidden" :items="items" @more="drawerOpen = true" />
    <AppDrawer v-model:open="drawerOpen" :items="items" :user="auth.user" @logout="logout" />
  </div>
</template>
