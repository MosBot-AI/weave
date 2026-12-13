// Start one matrix per claimed environment. Exporting the template makes no real calls.
const checks = {
  microphone: 'Capture a fresh clip from a trusted origin and verify text fallback after denial.',
  lockScreen: 'Lock and unlock the actual device. Check last sync and task continuity.',
  networkChange: 'Change device networks mid-task and recover from an authorized snapshot.',
  push: 'Confirm one generic notice without report contents on the intended device.',
  cloudASR: 'Check explicit destination consent and cancel without unauthorized fallback.',
  externalMemory: 'Revoke access and verify stale results no longer appear.',
  liveDelivery: 'Verify a private inbox receipt. Verify approved external delivery separately if claimed.',
}

export function t13Matrix() {
  return Object.entries(checks).map(([capability, check]) => ({
    capability, check, simulated: 'unrun', real: 'unverified', enabled: false,
  }))
}

if (import.meta.main) console.log(JSON.stringify({ test: 'T13', checks: t13Matrix() }, null, 2))
