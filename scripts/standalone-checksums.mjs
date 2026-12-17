import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'

// settings.js 与 update.php 属于运行环境，不能随自更新替换。
const files = ['index.html']
for (const directory of ['assets', 'images']) {
  for (const entry of readdirSync('dist/' + directory, { recursive: true })) {
    // Windows returns nested entries with backslashes. ZIP and updater keys use "/".
    const file = directory + '/' + entry.replaceAll('\\', '/')
    if (statSync('dist/' + file).isFile()) files.push(file)
  }
}
const checksums = Object.fromEntries(
  files.sort().map((file) => [
    file,
    createHash('sha256')
      .update(readFileSync('dist/' + file))
      .digest('hex'),
  ])
)
writeFileSync(
  'dist/release-sha256.json',
  JSON.stringify(checksums, null, 2) + '\n'
)
