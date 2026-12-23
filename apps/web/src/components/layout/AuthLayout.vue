<script setup lang="ts">
import { Activity, Dumbbell, ShieldCheck } from 'lucide-vue-next'
import { RouterView } from 'vue-router'
import BrandMark from './BrandMark.vue'
import OfflineBanner from './OfflineBanner.vue'

// What VisionFlow does, from BRD §1 and §3, shown beside the login form on desktop.
const features = [
  { icon: Activity, title: 'Theo dõi trực tiếp có AI', text: 'Livestream 1:1, nhận diện khung xương bàn tay và đếm số lần tập.' },
  { icon: Dumbbell, title: 'Bài tập cá nhân hóa', text: 'Bác sĩ tạo bài tập, video hướng dẫn và giao cho từng bệnh nhân.' },
  { icon: ShieldCheck, title: 'Quyền riêng tư', text: 'Chỉ lưu dữ liệu khung xương khi bệnh nhân đồng ý, không lưu video gốc.' },
]
</script>

<!-- Login and other pages for logged-out users. Desktop: brand panel + form; mobile: form only. -->
<template>
  <OfflineBanner class="fixed inset-x-0 top-0 z-50" />
  <div class="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
    <aside class="relative hidden overflow-hidden bg-sidebar p-12 lg:flex lg:flex-col">
      <BrandMark />
      <div class="my-auto max-w-md">
        <h2 class="text-3xl leading-tight font-semibold text-white">Phục hồi chức năng bàn tay, theo dõi từ xa</h2>
        <p class="mt-3 text-sidebar-text">Kết nối bác sĩ và bệnh nhân trong từng buổi tập, ở bất cứ đâu.</p>
        <ul class="mt-10 space-y-6">
          <li v-for="feature in features" :key="feature.title" class="flex gap-4">
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-sidebar-hover text-brand-300">
              <component :is="feature.icon" class="size-5" aria-hidden="true" />
            </span>
            <div>
              <p class="font-medium text-white">{{ feature.title }}</p>
              <p class="text-sm text-sidebar-text">{{ feature.text }}</p>
            </div>
          </li>
        </ul>
      </div>
      <p class="text-xs text-sidebar-text">© VisionFlow · Đồ án IT4409</p>
      <!-- Soft glow in the corner: decoration only. -->
      <div class="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full bg-brand-500/20 blur-3xl" aria-hidden="true" />
    </aside>

    <main class="grid place-items-center bg-canvas px-4 py-10">
      <div class="w-full max-w-sm">
        <BrandMark :dark="false" class="mb-6 justify-center lg:hidden" />
        <div class="card p-6 sm:p-8">
          <RouterView />
        </div>
      </div>
    </main>
  </div>
</template>
