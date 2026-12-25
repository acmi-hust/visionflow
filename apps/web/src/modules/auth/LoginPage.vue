<script setup lang="ts">
import { Eye, EyeOff, LogIn } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { HOME_BY_ROLE } from '../../config/navigation'
import { apiErrorCode, apiErrorMessage } from '../../lib/apiError'
import { safeRedirect } from '../../lib/safeRedirect'
import { useAuthStore } from '../../stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const email = ref('')
const password = ref('')
const showPassword = ref(false)
const submitting = ref(false)
const errorMessage = ref('')

const isDev = import.meta.env.DEV
const canSubmit = computed(() => email.value.trim().length > 0 && password.value.length > 0 && !submitting.value)

const devAccounts = [
  { label: 'Bác sĩ', email: 'doctor@visionflow.local' },
  { label: 'Bệnh nhân 1', email: 'patient1@visionflow.local' },
  { label: 'Quản trị', email: 'admin@visionflow.local' },
]

function fillDevAccount(demoEmail: string) {
  email.value = demoEmail
  password.value = 'visionflow123'
  errorMessage.value = ''
}

async function onSubmit() {
  if (!canSubmit.value) return
  submitting.value = true
  errorMessage.value = ''
  try {
    const user = await auth.login(email.value.trim(), password.value)
    const target = safeRedirect(route.query.redirect) ?? { name: HOME_BY_ROLE[user.role] }
    await router.push(target)
  } catch (error) {
    errorMessage.value =
      apiErrorCode(error) === 'UNAUTHORIZED' ? 'Email hoặc mật khẩu không đúng.' : apiErrorMessage(error)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold text-ink">Đăng nhập</h1>
    <p class="mt-1 text-sm text-muted">Nhập tài khoản VisionFlow được quản trị viên cấp.</p>

    <form class="mt-6 grid gap-4" novalidate @submit.prevent="onSubmit">
      <div>
        <label for="login-email" class="mb-1.5 block text-sm font-medium text-ink">Email</label>
        <input
          id="login-email"
          v-model="email"
          type="email"
          autocomplete="email"
          required
          placeholder="ten@visionflow.local"
          class="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink focus:border-brand-500"
        />
      </div>

      <div>
        <label for="login-password" class="mb-1.5 block text-sm font-medium text-ink">Mật khẩu</label>
        <div class="relative">
          <input
            id="login-password"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="current-password"
            required
            placeholder="Nhập mật khẩu"
            class="min-h-11 w-full rounded-lg border border-line bg-surface py-2 pr-11 pl-3 text-ink focus:border-brand-500"
          />
          <button
            type="button"
            class="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"
            :aria-label="showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"
            @click="showPassword = !showPassword"
          >
            <EyeOff v-if="showPassword" class="size-4" aria-hidden="true" />
            <Eye v-else class="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p v-if="errorMessage" role="alert" class="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
        {{ errorMessage }}
      </p>

      <button type="submit" class="btn-primary mt-1 w-full" :disabled="!canSubmit">
        <LogIn class="size-4" aria-hidden="true" />
        {{ submitting ? 'Đang đăng nhập…' : 'Đăng nhập' }}
      </button>
    </form>

    <div v-if="isDev" class="mt-6 border-t border-line pt-4">
      <p class="text-xs font-medium text-muted">Tài khoản mẫu (chỉ hiện ở môi trường DEV):</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          v-for="account in devAccounts"
          :key="account.email"
          type="button"
          class="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand-400 hover:bg-brand-50"
          @click="fillDevAccount(account.email)"
        >
          {{ account.label }}
        </button>
      </div>
    </div>
  </div>
</template>
