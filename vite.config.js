import { networkInterfaces } from 'node:os'
import react from '@vitejs/plugin-react'

function lanHost() {
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list || []) {
      if ((net.family === 'IPv4' || net.family === 4) && !net.internal) return net.address
    }
  }
  return ''
}

export default {
  plugins: [react()],
  server: { host: true },
  preview: { host: true },
  define: { __LAN_HOST__: JSON.stringify(lanHost()) },
}
