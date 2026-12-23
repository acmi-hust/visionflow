<script setup lang="ts">
import { ShieldAlert } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
</script>

<!-- The user is logged in but their role may not open the page they asked for. -->
<template>
  <div class="card">
    <EmptyState :icon="ShieldAlert" title="Bạn không có quyền truy cập trang này" description="Trang này dành cho vai trò khác. Nếu bạn cho rằng đây là nhầm lẫn, hãy liên hệ quản trị viên.">
      <RouterLink :to="{ name: 'home' }" class="btn-primary">Về trang chủ</RouterLink>
    </EmptyState>
  </div>
</template>
