// Render the real dialog and query client without contacting any API.
import path from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'

const output = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [react()],
  resolve: { alias: { '@': path.resolve('src') } },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    write: false,
    lib: { entry: 'tests/coupon-dialog.jsx', formats: ['iife'], name: 'couponTest' },
  },
})
const script = [output].flat()[0].output.find((asset) => asset.isEntry).code
process.stdout.write(
  '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'">' +
    '</head><body><div id="root"></div><script>' +
    script.replaceAll('</script', '<\\/script') +
    '</script></body></html>'
)
