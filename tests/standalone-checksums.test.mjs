import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('独立版清单对 Windows 递归目录使用 ZIP 路径分隔符', async (t) => {
  const cwd = process.cwd()
  const root = fs.mkdtempSync(join(tmpdir(), 'board-checksums-'))
  const readDir = fs.readdirSync
  try {
    process.chdir(root)
    fs.mkdirSync('dist/assets', { recursive: true })
    fs.mkdirSync('dist/images/dark', { recursive: true })
    fs.writeFileSync('dist/images/dark/logo.png', 'icon')
    fs.writeFileSync('dist/index.html', 'entry')
    t.mock.method(fs, 'readdirSync', (dir, options) =>
      readDir(dir, options).map((file) => file.replaceAll('/', '\\'))
    )
    syncBuiltinESMExports()
    await import('../scripts/standalone-checksums.mjs')
    const sums = JSON.parse(fs.readFileSync('dist/release-sha256.json', 'utf8'))
    assert.deepEqual(Object.keys(sums), ['images/dark/logo.png', 'index.html'])
    assert.equal(
      sums['images/dark/logo.png'],
      createHash('sha256').update('icon').digest('hex')
    )
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    process.chdir(cwd)
    fs.rmSync(root, { recursive: true, force: true })
  }
})
