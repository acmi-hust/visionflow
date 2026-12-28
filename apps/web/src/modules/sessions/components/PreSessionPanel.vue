<script setup lang="ts">
import type { MyAssignment } from '@visionflow/shared'
import { Camera, CircleCheck, LoaderCircle, Mic, MicOff, Play, RotateCw, TriangleAlert } from 'lucide-vue-next'
import { computed } from 'vue'
import type { DisplayMode } from '../../../engine/live/displayModes'
import { EXERCISE_TYPE_HINT, EXERCISE_TYPE_LABEL, HAND_LABEL } from '../../../lib/format'
import { CAMERA_ERROR_TEXT, DEVICE_CHECK_TEXT } from '../sessionText'
import type { CameraState, DeviceCheck } from '../useSessionMedia'
import ConsentFields from './ConsentFields.vue'
import DisplayModePicker from './DisplayModePicker.vue'

const props = defineProps<{
  assignment: MyAssignment
  camera: CameraState
  hasMicrophone: boolean
  micLevel: number
  deviceCheck: DeviceCheck
  starting: boolean
  error: string
}>()
const mode = defineModel<DisplayMode>('mode', { required: true })
const livestream = defineModel<boolean>('livestream', { required: true })
const storage = defineModel<boolean>('storage', { required: true })
defineEmits<{ openCamera: []; retryCheck: []; start: [] }>()

const cameraError = computed(() => {
  const state = props.camera
  return state === 'denied' || state === 'not_found' || state === 'unavailable' ? CAMERA_ERROR_TEXT[state] : null
})
const ready = computed(() => props.camera === 'on' && (props.deviceCheck === 'ok' || props.deviceCheck === 'slow'))
</script>

<template>
  <div class="space-y-5">
    <section class="card p-4">
      <h2 class="font-semibold text-ink">{{ assignment.exerciseSnapshot.name }}</h2>
      <p class="text-sm text-muted">
        {{ EXERCISE_TYPE_LABEL[assignment.exerciseSnapshot.exerciseType] }} · {{ HAND_LABEL[assignment.configuration.targetHand] }} ·
        {{ assignment.configuration.repetitions }} lần × {{ assignment.configuration.sets }} hiệp
      </p>
      <p class="mt-2 text-sm text-ink">{{ EXERCISE_TYPE_HINT[assignment.exerciseSnapshot.exerciseType] }}</p>
    </section>

    <section class="card space-y-3 p-4" aria-labelledby="device-title">
      <h2 id="device-title" class="font-semibold text-ink">Kiểm tra camera và micro</h2>

      <template v-if="camera === 'off' || cameraError">
        <p v-if="cameraError" role="alert" class="flex gap-2 text-sm text-danger">
          <TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {{ cameraError }}
        </p>
        <button type="button" class="btn-primary w-full" @click="$emit('openCamera')">
          <Camera class="size-4" aria-hidden="true" /> {{ cameraError ? 'Thử lại' : 'Bật camera và micro' }}
        </button>
      </template>

      <p v-else-if="camera === 'opening'" role="status" class="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Đang mở camera…
      </p>

      <ul v-else class="space-y-3 text-sm">
        <li class="flex items-center gap-2 text-ink">
          <CircleCheck class="size-4 text-success" aria-hidden="true" /> Camera đang hoạt động
        </li>
        <li v-if="hasMicrophone" class="flex items-center gap-2 text-ink">
          <Mic class="size-4 shrink-0 text-success" aria-hidden="true" />
          <span class="shrink-0">Nói thử để kiểm tra micro</span>
          <span class="h-2 flex-1 overflow-hidden rounded-full bg-line" role="meter" aria-label="Âm lượng micro" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(micLevel * 100)">
            <span class="block h-full rounded-full bg-brand-500 transition-[width] duration-100" :style="{ width: `${Math.round(micLevel * 100)}%` }" />
          </span>
        </li>
        <li v-else class="flex gap-2 text-warning">
          <MicOff class="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Không dùng được micro. Bạn vẫn tự tập được; buổi tập có bác sĩ cần micro.
        </li>
        <li v-if="deviceCheck !== 'idle'" role="status" class="flex gap-2" :class="{ 'text-muted': deviceCheck === 'running', 'text-ink': deviceCheck === 'ok', 'text-warning': deviceCheck === 'slow', 'text-danger': deviceCheck === 'failed' }">
          <LoaderCircle v-if="deviceCheck === 'running'" class="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
          <CircleCheck v-else-if="deviceCheck === 'ok'" class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <TriangleAlert v-else class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{{ DEVICE_CHECK_TEXT[deviceCheck] }}</span>
        </li>
      </ul>
      <button v-if="deviceCheck === 'failed'" type="button" class="btn-secondary w-full" @click="$emit('retryCheck')">
        <RotateCw class="size-4" aria-hidden="true" /> Kiểm tra lại
      </button>
    </section>

    <section class="card space-y-5 p-4">
      <DisplayModePicker v-model="mode" />
      <ConsentFields v-model:livestream="livestream" v-model:storage="storage" />
    </section>

    <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
    <button type="button" class="btn-primary w-full" :disabled="!ready || starting" @click="$emit('start')">
      <Play class="size-4" aria-hidden="true" /> {{ starting ? 'Đang bắt đầu…' : 'Bắt đầu buổi tập' }}
    </button>
  </div>
</template>
