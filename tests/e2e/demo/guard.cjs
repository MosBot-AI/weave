// Test-only egress sentinel for DSH under a temporary profile. It records
// attempt counts only, never hostnames, headers, tokens or message contents.
const net = require('node:net')
const fs = require('node:fs')
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const endpoint = Array.isArray(args[0]) ? args[0][0] : args[0]
  const host = typeof endpoint === 'object' ? endpoint.host : args[1]
  const unix = typeof endpoint === 'string' || endpoint?.path
  if (!unix && typeof host === 'string' && !['localhost','127.0.0.1','::1'].includes(host)) {
    fs.appendFileSync(process.env.WEAVE_SENTINEL,'blocked\n')
    throw new Error('Offline acceptance blocked a non-loopback socket')
  }
  return connect.apply(this,args)
}
