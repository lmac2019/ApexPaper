import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
try {
  writeFileSync(
    '.dev.vars',
    'BETTER_AUTH_SECRET=' + randomBytes(32).toString('hex') + '\nDEFAULT_FEED=market\n',
    { flag: 'wx', mode: 0o600 },
  )
} catch (err) {
  if (err.code !== 'EEXIST') throw err
}
