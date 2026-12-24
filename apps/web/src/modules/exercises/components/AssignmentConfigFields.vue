<script setup lang="ts">
import { handSchema } from '@visionflow/shared'
import { useId } from 'vue'
import { HAND_LABEL } from '../../../lib/format'
import type { AssignmentConfiguration } from '../assignmentConfig'

const config = defineModel<AssignmentConfiguration>({ required: true })
const id = useId()
const HANDS = handSchema.options

// empty input -> NaN so validation catches it
function setNumber(field: 'repetitions' | 'sets' | 'holdSeconds', event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  config.value = { ...config.value, [field]: value }
}

const NUMBER_FIELDS = [
  { field: 'repetitions', label: 'Số lần', min: 1, max: 100, step: 1, unit: 'lần' },
  { field: 'sets', label: 'Số hiệp', min: 1, max: 20, step: 1, unit: 'hiệp' },
  { field: 'holdSeconds', label: 'Giữ tư thế', min: 0, max: 60, step: 1, unit: 'giây' },
] as const
</script>

<template>
  <div class="grid gap-4">
    <fieldset>
      <legend class="mb-1.5 text-sm font-medium text-ink">Tay tập <span class="text-danger">*</span></legend>
      <div class="grid grid-cols-2 gap-2">
        <label
          v-for="hand in HANDS"
          :key="hand"
          class="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-medium transition-colors has-focus-visible:outline-2 has-focus-visible:outline-brand-500"
          :class="config.targetHand === hand ? 'border-brand-500 bg-brand-500 text-white' : 'border-line bg-surface text-ink hover:bg-canvas'"
        >
          <input
            type="radio"
            :name="`${id}-hand`"
            :value="hand"
            :checked="config.targetHand === hand"
            class="sr-only"
            @change="config = { ...config, targetHand: hand }"
          />
          {{ HAND_LABEL[hand] }}
        </label>
      </div>
    </fieldset>

    <div class="grid grid-cols-3 gap-3">
      <div v-for="item in NUMBER_FIELDS" :key="item.field">
        <label :for="`${id}-${item.field}`" class="mb-1.5 block text-sm font-medium text-ink">
          {{ item.label }} <span v-if="item.field !== 'holdSeconds'" class="text-danger">*</span>
        </label>
        <div class="relative">
          <input
            :id="`${id}-${item.field}`"
            type="number"
            inputmode="numeric"
            :min="item.min"
            :max="item.max"
            :step="item.step"
            :value="Number.isNaN(config[item.field]) ? '' : config[item.field]"
            class="min-h-11 w-full rounded-lg border border-line bg-surface py-2 pr-12 pl-3 text-ink tabular-nums focus:border-brand-500"
            @input="setNumber(item.field, $event)"
          />
          <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">{{ item.unit }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
