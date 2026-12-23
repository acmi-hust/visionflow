<script setup lang="ts">
import { Compass } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import { HOME_BY_ROLE } from '../../config/navigation'
import { useAuthStore } from '../../stores/auth'

const auth = useAuthStore()
</script>

<template>
  <div class="grid min-h-dvh place-items-center bg-canvas px-4">
    <div class="card w-full max-w-md">
      <EmptyState :icon="Compass" title="Không tìm thấy trang" description="Đường dẫn không tồn tại hoặc đã bị thay đổi.">
        <RouterLink :to="{ name: auth.role ? HOME_BY_ROLE[auth.role] : 'login' }" class="btn-primary">Về trang chủ</RouterLink>
      </EmptyState>
    </div>
  </div>
</template>
