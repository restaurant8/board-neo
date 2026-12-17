import { readFileSync, writeFileSync } from 'node:fs'

const path = 'dist/.vite/manifest.json'
const manifest = JSON.parse(readFileSync(path, 'utf8'))
if (!manifest['index.html']?.isEntry) throw new Error('Missing admin entry')
// This version supports patch updates, hidden source secrets and exact cleanup.
manifest['index.html'].xboardAdminContract = 2
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
