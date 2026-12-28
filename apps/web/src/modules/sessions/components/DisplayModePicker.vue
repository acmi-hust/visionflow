<script setup lang="ts">
import { DISPLAY_MODES, type DisplayMode } from '../../../engine/live/displayModes'
import { DISPLAY_MODE_TEXT } from '../sessionText'

const mode = defineModel<DisplayMode>({ required: true })
</script>

<template>
  <fieldset>
    <legend class="mb-2 text-sm font-medium text-ink">Chế độ hiển thị</legend>
    <div class="grid grid-cols-2 gap-2">
      <label
        v-for="option in DISPLAY_MODES"
        :key="option"
        class="flex cursor-pointer flex-col rounded-lg border px-3 py-2 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-brand-500"
        :class="mode === option ? 'border-brand-500 bg-brand-50' : 'border-line hover:bg-canvas'"
      >
        <input v-model="mode" type="radio" name="display-mode" :value="option" class="sr-only" />
        <span class="font-medium text-ink">{{ DISPLAY_MODE_TEXT[option].label }}</span>
        <span class="text-xs text-muted">{{ DISPLAY_MODE_TEXT[option].hint }}</span>
      </label>
    </div>
  </fieldset>
</template>
