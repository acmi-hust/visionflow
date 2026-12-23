<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import AppShell from './components/layout/AppShell.vue'
import AuthLayout from './components/layout/AuthLayout.vue'

// Not included in the production build.
const DevRoleSwitcher = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./components/dev/DevRoleSwitcher.vue'))
  : null

const route = useRoute()
// Each page picks its layout in router.ts (meta.layout). Before the first page loads,
// route.matched is empty, so nothing is drawn instead of a shell without a user.
const layout = computed(() => (route.matched.length ? (route.meta.layout ?? 'app') : null))
</script>

<template>
  <AppShell v-if="layout === 'app' || layout === 'focus'" :focus="layout === 'focus'" />
  <AuthLayout v-else-if="layout === 'auth'" />
  <RouterView v-else-if="layout === 'blank'" />
  <component :is="DevRoleSwitcher" v-if="DevRoleSwitcher" />
</template>
