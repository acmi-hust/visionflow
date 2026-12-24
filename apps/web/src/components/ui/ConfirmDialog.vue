<script setup lang="ts">
import { ref, useId, watch } from 'vue'

withDefaults(
  defineProps<{ title: string; message: string; confirmLabel?: string; busy?: boolean; error?: string }>(),
  { confirmLabel: 'Xác nhận', busy: false, error: '' },
)
const open = defineModel<boolean>('open', { required: true })
defineEmits<{ confirm: [] }>()

const id = useId()
const dialog = ref<HTMLDialogElement | null>(null)
watch(open, (isOpen) => (isOpen ? dialog.value?.showModal() : dialog.value?.close()))
</script>

<template>
  <dialog
    ref="dialog"
    role="alertdialog"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="`${id}-message`"
    class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-card bg-surface p-5 text-ink shadow-xl backdrop:bg-ink/50"
    @close="open = false"
  >
    <h2 :id="`${id}-title`" class="text-lg font-semibold">{{ title }}</h2>
    <p :id="`${id}-message`" class="mt-2 text-sm text-muted">{{ message }}</p>
    <p v-if="error" role="alert" class="mt-3 text-sm text-danger">{{ error }}</p>
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="btn-secondary" :disabled="busy" @click="open = false">Hủy</button>
      <button type="button" class="btn-danger" :disabled="busy" @click="$emit('confirm')">{{ busy ? 'Đang xử lý…' : confirmLabel }}</button>
    </div>
  </dialog>
</template>
