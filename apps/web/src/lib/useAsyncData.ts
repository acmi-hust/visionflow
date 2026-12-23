import { ref, shallowRef } from 'vue'

/**
 * Loads data for a page and tracks the three UI states (loading, error, data).
 * `reload()` loads again, e.g. from ErrorState's "Thử lại" button or after the filters change.
 * If an older request finishes after a newer one, its result is ignored.
 */
export function useAsyncData<T>(load: () => Promise<T>) {
  const data = shallowRef<T | null>(null)
  const error = shallowRef<unknown>(null)
  const loading = ref(false)
  let latest = 0

  async function reload() {
    const request = ++latest
    loading.value = true
    error.value = null
    try {
      const result = await load()
      if (request === latest) data.value = result
    } catch (caught) {
      if (request === latest) error.value = caught
    } finally {
      if (request === latest) loading.value = false
    }
  }

  void reload()
  return { data, error, loading, reload }
}
