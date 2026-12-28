<script setup lang="ts">
import type { MyAssignment, ResultMetrics, Session } from '@visionflow/shared'
import { ClipboardList } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, RouterLink, useRoute } from 'vue-router'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'
import { PAGE_DESCRIPTION } from '../../config/navigation'
import { preloadAssets } from '../../engine/ai/assets'
import { feedbackFor, type EvaluationResult, type Feedback } from '../../engine/ai/evaluators'
import type { DisplayMode } from '../../engine/live/displayModes'
import { SessionMetrics } from '../../engine/live/sessionMetrics'
import { sessionProgress } from '../../engine/live/sessionProgress'
import { apiErrorMessage } from '../../lib/apiError'
import { orpc } from '../../lib/orpc'
import { useAsyncData } from '../../lib/useAsyncData'
import LiveStudioPanel from './components/LiveStudioPanel.vue'
import PreSessionPanel from './components/PreSessionPanel.vue'
import SessionSummary from './components/SessionSummary.vue'
import { useSessionMedia } from './useSessionMedia'

/** How long a message from an event (a rep, a wrong finger) stays before the steady hint returns. */
const EVENT_FEEDBACK_MS = 1500

const route = useRoute()
const assignments = useAsyncData(() => orpc.assignments.listForPatient())
const assignment = computed<MyAssignment | null>(
  () => assignments.data.value?.find((item) => item.id === route.query.assignmentId && item.status === 'active') ?? null,
)

type Step = 'setup' | 'live' | 'summary'
const step = ref<Step>('setup')
const displayMode = ref<DisplayMode>('ai_overlay')
const media = useSessionMedia(displayMode, () => assignment.value?.configuration.targetHand ?? 'right')
const { video, canvas } = media

const consent = reactive({ livestreamConsent: false, storageConsent: false })
const session = shallowRef<Session | null>(null)
const starting = ref(false)
const startError = ref('')

const metrics = new SessionMetrics()
const progress = shallowRef(sessionProgress(0, { repetitions: 1, sets: 1 }))
const feedback = shallowRef<Feedback | null>(null)
let eventFeedbackUntil = 0
const consentBusy = ref(false)
const consentError = ref('')

const confirmFinish = ref(false)
const finalMetrics = shallowRef<ResultMetrics | null>(null)
const saving = ref(false)
const saveError = ref('')

async function start(): Promise<void> {
  const current = assignment.value
  if (!current || starting.value) return
  starting.value = true
  startError.value = ''
  try {
    session.value = await orpc.sessions.create({ assignmentId: current.id, ...consent })
    const { exerciseType, evaluationRules } = current.exerciseSnapshot
    media.engine.configure({ exerciseType, rules: evaluationRules, targetHand: current.configuration.targetHand })
    metrics.start(performance.now())
    progress.value = sessionProgress(0, current.configuration)
    feedback.value = null
    step.value = 'live'
  } catch (error) {
    startError.value = apiErrorMessage(error)
  } finally {
    starting.value = false
  }
}

function onResult(result: EvaluationResult | null): void {
  // null: no exercise configured yet, as in the device check
  if (step.value !== 'live' || !result || !assignment.value) return
  metrics.add(result)

  const now = performance.now()
  const next = feedbackFor(result)
  if (next.fromEvent) {
    feedback.value = next
    eventFeedbackUntil = now + EVENT_FEEDBACK_MS
  } else if (now >= eventFeedbackUntil && (next.text !== feedback.value?.text || next.tone !== feedback.value.tone)) {
    feedback.value = next
  }

  if (result.repCount !== progress.value.total) {
    progress.value = sessionProgress(result.repCount, assignment.value.configuration)
    if (progress.value.done) void finish()
  }
}

async function changeConsent(key: 'livestreamConsent' | 'storageConsent', value: boolean): Promise<void> {
  if (!session.value) return
  consentBusy.value = true
  consentError.value = ''
  try {
    const { livestreamConsent, storageConsent } = session.value.consent
    session.value = await orpc.sessions.updateConsent({ id: session.value.id, livestreamConsent, storageConsent, [key]: value })
  } catch (error) {
    consentError.value = apiErrorMessage(error)
  } finally {
    consentBusy.value = false
  }
}

function requestFinish(): void {
  if (progress.value.done) void finish()
  else confirmFinish.value = true
}

// The metrics are taken once, so a retry after a failed save sends the same session
async function finish(): Promise<void> {
  if (!session.value || step.value !== 'live') return
  confirmFinish.value = false
  finalMetrics.value = metrics.result(performance.now())
  step.value = 'summary'
  media.close()
  await save()
}

async function save(): Promise<void> {
  if (!session.value || !finalMetrics.value) return
  saving.value = true
  saveError.value = ''
  try {
    session.value = await orpc.sessions.complete({ id: session.value.id, resultMetrics: finalMetrics.value })
  } catch (error) {
    saveError.value = apiErrorMessage(error)
  } finally {
    saving.value = false
  }
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  if (step.value === 'live') event.preventDefault()
}

let unsubscribe: (() => void) | null = null
onMounted(() => {
  void preloadAssets().catch(() => {})
  unsubscribe = media.engine.onResult(onResult)
  window.addEventListener('beforeunload', warnBeforeUnload)
})
onUnmounted(() => {
  unsubscribe?.()
  window.removeEventListener('beforeunload', warnBeforeUnload)
})
onBeforeRouteLeave(() => step.value !== 'live' || window.confirm('Buổi tập chưa kết thúc và kết quả sẽ không được lưu. Bạn vẫn muốn rời trang?'))
</script>

<template>
  <PageHeader title="Phiên tập" :description="PAGE_DESCRIPTION.session" />

  <LoadingState v-if="assignments.loading.value && !assignments.data.value" />
  <div v-else-if="assignments.error.value" class="card">
    <ErrorState :message="apiErrorMessage(assignments.error.value)" @retry="assignments.reload" />
  </div>
  <div v-else-if="assignments.data.value && !assignment" class="card">
    <EmptyState :icon="ClipboardList" title="Không tìm thấy bài tập" description="Bài tập có thể đã được bác sĩ thay đổi hoặc kết thúc.">
      <RouterLink :to="{ name: 'my-exercises' }" class="btn-primary">Về danh sách bài tập</RouterLink>
    </EmptyState>
  </div>

  <template v-else-if="assignment">
    <SessionSummary
      v-if="step === 'summary' && finalMetrics"
      :metrics="finalMetrics"
      :target="assignment.configuration.repetitions * assignment.configuration.sets"
      :saving="saving"
      :error="saveError"
      @retry="save"
    />

    <div v-show="step !== 'summary'" class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="relative aspect-video overflow-hidden rounded-card bg-sidebar">
        <video ref="video" class="pointer-events-none absolute size-px opacity-0" muted playsinline aria-hidden="true" />
        <canvas ref="canvas" class="size-full object-contain" aria-label="Hình camera của bạn" />
        <p v-if="media.camera.value !== 'on'" class="absolute inset-0 grid place-items-center px-4 text-center text-sm text-sidebar-text">
          Bật camera để xem trước hình của bạn
        </p>
        <template v-if="step === 'live'">
          <p class="absolute top-3 left-3 rounded-lg bg-ink/70 px-3 py-1.5 text-sm font-medium text-white tabular-nums">
            {{ progress.total }}/{{ progress.target }} lần
          </p>
          <p
            v-if="feedback"
            role="status"
            aria-live="polite"
            class="absolute inset-x-3 bottom-3 rounded-lg px-4 py-2.5 text-center text-base font-medium text-white"
            :class="{ 'bg-ink/75': feedback.tone === 'info', 'bg-success/90': feedback.tone === 'success', 'bg-warning/90': feedback.tone === 'warning' }"
          >
            {{ feedback.text }}
          </p>
        </template>
      </div>

      <PreSessionPanel
        v-if="step === 'setup'"
        v-model:mode="displayMode"
        v-model:livestream="consent.livestreamConsent"
        v-model:storage="consent.storageConsent"
        :assignment="assignment"
        :camera="media.camera.value"
        :has-microphone="media.hasMicrophone.value"
        :mic-level="media.micLevel.value"
        :device-check="media.deviceCheck.value"
        :starting="starting"
        :error="startError"
        @open-camera="media.open"
        @retry-check="media.checkDevice"
        @start="start"
      />
      <LiveStudioPanel
        v-else-if="step === 'live' && session"
        v-model:mode="displayMode"
        :progress="progress"
        :session="session"
        :consent-busy="consentBusy"
        :consent-error="consentError"
        @consent="changeConsent"
        @finish="requestFinish"
      />
    </div>

    <ConfirmDialog
      v-model:open="confirmFinish"
      title="Kết thúc buổi tập?"
      :message="`Bạn đã làm ${progress.total}/${progress.target} lần. Kết quả hiện tại sẽ được lưu.`"
      confirm-label="Kết thúc"
      @confirm="finish"
    />
  </template>
</template>
