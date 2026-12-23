<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<!--
  Page title row. On desktop the top bar already shows the title and subtitle (as in the
  mockup), so only the buttons in the default slot (e.g. "Tạo bài tập") stay visible there.
-->
<template>
  <header
    class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:justify-end"
    :class="{ 'lg:hidden': !$slots.default }"
  >
    <div class="min-w-0 lg:hidden">
      <h1 class="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{{ title }}</h1>
      <p v-if="description" class="mt-1 text-sm text-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.default" class="flex shrink-0 flex-wrap gap-2">
      <slot />
    </div>
  </header>
</template>
