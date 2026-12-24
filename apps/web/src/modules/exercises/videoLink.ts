// links expire after 1h, reload at most once a minute
export function reloadOnVideoError(reload: () => unknown) {
  let last = 0
  return () => {
    if (Date.now() - last < 60_000) return
    last = Date.now()
    void Promise.resolve(reload()).catch(() => {})
  }
}
