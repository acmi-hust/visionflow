<script setup lang="ts">
import type { Session } from '@visionflow/shared'
import { Square } from 'lucide-vue-next'
import ProgressBar from '../../../components/ui/ProgressBar.vue'
import type { DisplayMode } from '../../../engine/live/displayModes'
import type { SessionProgress } from '../../../engine/live/sessionProgress'
import ConsentFields from './ConsentFields.vue'
import DisplayModePicker from './DisplayModePicker.vue'

defineProps<{
  progress: SessionProgress
  session: Session
  consentBusy: boolean
  consentError: string
}>()
const mode = defineModel<DisplayMode>('mode', { required: true })
defineEmits<{ consent: [key: 'livestreamConsent' | 'storageConsent', value: boolean]; finish: [] }>()
</script>

<template>
  <div class="space-y-5">
    <section class="card p-4" aria-labelledby="progress-title">
      <h2 id="progress-title" class="sr-only">Tiến độ</h2>
      <div class="grid grid-cols-2 gap-3 text-center">
        <div class="rounded-lg bg-canvas px-2 py-3">
          <p class="text-2xl font-semibold text-ink tabular-nums">{{ progress.set }}/{{ progress.sets }}</p>
          <p class="text-xs text-muted">hiệp</p>
        </div>
        <div class="rounded-lg bg-canvas px-2 py-3">
          <p class="text-2xl font-semibold text-ink tabular-nums">{{ progress.repInSet }}/{{ progress.repetitions }}</p>
          <p class="text-xs text-muted">lần trong hiệp</p>
        </div>
      </div>
      <ProgressBar class="mt-4" :value="progress.total / progress.target" label="Tiến độ buổi tập" />
    </section>

    <section class="card space-y-5 p-4">
      <DisplayModePicker v-model="mode" />
      <div>
        <ConsentFields
          :livestream="session.consent.livestreamConsent"
          :storage="session.consent.storageConsent"
          :show-livestream="session.mode === 'supervised'"
          :disabled="consentBusy"
          @update:livestream="(value) => $emit('consent', 'livestreamConsent', value)"
          @update:storage="(value) => $emit('consent', 'storageConsent', value)"
        />
        <p class="mt-2 text-xs text-muted">Bạn có thể đổi lựa chọn bất cứ lúc nào trong buổi tập.</p>
        <p v-if="consentError" role="alert" class="mt-2 text-sm text-danger">{{ consentError }}</p>
      </div>
    </section>

    <button type="button" class="btn-secondary w-full" @click="$emit('finish')">
      <Square class="size-4" aria-hidden="true" /> Kết thúc buổi tập
    </button>
  </div>
</template>
