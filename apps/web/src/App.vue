<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
</script>

<!-- Issue #11 replaces this with the responsive, role-aware app shell. -->
<template>
  <header class="border-b border-slate-200 p-4">
    <RouterLink to="/" class="text-lg font-semibold">VisionFlow</RouterLink>
  </header>
  <main class="mx-auto max-w-5xl p-4">
    <RouterView />
  </main>
</template>
