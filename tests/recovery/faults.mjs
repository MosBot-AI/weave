export const faultPoints = ['wake', 'claim', 'checkpoint', 'inbox', 'receipt']

// In a subprocess a test may pass a termination hook instead of the default throw.
export function failOnce(point, fail = () => { throw new Error('Injected failure at ' + point) }) {
  if (!faultPoints.includes(point)) throw new Error('Unknown fault point: ' + point)
  let armed = true
  return current => {
    if (armed && current === point) {
      armed = false
      fail()
    }
  }
}

// Record the effect before losing the first acknowledgement. Count every attempt,
// including retries, so an accidental duplicate cannot be hidden by this receiver.
export function lostReceiptReceiver() {
  const attempts = []
  const interrupt = failOnce('receipt')
  return {
    deliver(id) {
      attempts.push(id)
      interrupt('receipt')
      return { delivery_id: id }
    },
    lookup(id) {
      return attempts.includes(id) ? { delivery_id: id } : undefined
    },
    count(id) {
      return attempts.filter(value => value === id).length
    },
  }
}
