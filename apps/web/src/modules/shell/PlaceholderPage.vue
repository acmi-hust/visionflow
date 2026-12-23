<script setup lang="ts">
import { Hammer } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import PageHeader from '../../components/ui/PageHeader.vue'

const route = useRoute()
</script>

<!-- Temporary page for routes whose issue is not done yet. Replace it in the router. -->
<template>
  <PageHeader :title="route.meta.title ?? 'VisionFlow'" />
  <div class="card">
    <EmptyState :icon="Hammer" title="Trang đang được xây dựng" description="Chức năng này sẽ có trong các bản cập nhật tới." />
  </div>
</template>
