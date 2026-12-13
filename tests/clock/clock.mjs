export function clock(start) {
  let value = Date.parse(start)
  if (!Number.isFinite(value)) throw new Error('Invalid start')
  return {
    now: () => value,
    advance(ms) {
      if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isFinite(new Date(value + ms).valueOf())) throw new Error('Invalid time step')
      value += ms
    },
  }
}
