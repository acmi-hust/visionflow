<script setup lang="ts">
import { RouterView } from 'vue-router'
import BrandMark from './BrandMark.vue'
</script>

<!-- Login and other pages for logged-out users: a centered card. -->
<template>
  <div class="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
    <div class="w-full max-w-sm">
      <BrandMark :dark="false" class="mb-6 justify-center" />
      <div class="card p-6">
        <RouterView />
      </div>
    </div>
  </div>
</template>
