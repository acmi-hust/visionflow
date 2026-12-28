<script setup lang="ts">
withDefaults(defineProps<{ disabled?: boolean; showLivestream?: boolean }>(), { disabled: false, showLivestream: true })
const livestream = defineModel<boolean>('livestream', { required: true })
const storage = defineModel<boolean>('storage', { required: true })
</script>

<!-- The two consents are separate (BRD §3.5): sharing live does not mean agreeing to storage. -->
<template>
  <fieldset class="space-y-3">
    <legend class="mb-2 text-sm font-medium text-ink">Sự đồng ý của bạn</legend>
    <label v-if="showLivestream" class="flex cursor-pointer gap-3 text-sm">
      <input v-model="livestream" type="checkbox" :disabled="disabled" class="mt-0.5 size-4 shrink-0 accent-brand-600" />
      <span>
        <span class="font-medium text-ink">Chia sẻ hình và tiếng trực tiếp cho bác sĩ</span>
        <span class="block text-xs text-muted">Bác sĩ theo dõi và trò chuyện với bạn khi tập. Nếu không chọn, bạn tự tập theo hướng dẫn trên màn hình.</span>
      </span>
    </label>
    <label class="flex cursor-pointer gap-3 text-sm">
      <input v-model="storage" type="checkbox" :disabled="disabled" class="mt-0.5 size-4 shrink-0 accent-brand-600" />
      <span>
        <span class="font-medium text-ink">Lưu chuyển động bàn tay để bác sĩ xem lại</span>
        <span class="block text-xs text-muted">Chỉ lưu khung bàn tay, không lưu video và âm thanh.</span>
      </span>
    </label>
  </fieldset>
</template>
