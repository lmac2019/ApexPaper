import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const [target, id] = process.argv.slice(2)
if (!['local', 'remote', 'test'].includes(target) || !/^[A-Za-z0-9_-]{8,128}$/.test(id ?? '')) {
  console.error('Supply the account ID shown in My account. Example: npm run owner:local -- YOUR_ACCOUNT_ID')
  process.exit(1)
}
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url))
const args = target === 'test' ? ['--local', '--persist-to', '.wrangler/e2e'] : ['--' + target]
// The foreign key refuses unknown IDs. Input above permits only ID characters.
execFileSync(
  process.execPath,
  [
    target === 'remote' ? wrangler : 'scripts/local.mjs',
    'd1',
    'execute',
    'apexpaper',
    ...args,
    '--command',
    "INSERT INTO monitors(owner) VALUES('" + id + "') ON CONFLICT DO NOTHING",
  ],
  { stdio: 'inherit' },
)
