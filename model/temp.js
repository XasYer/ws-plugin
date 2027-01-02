import { mkdirSync } from 'node:fs'
import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const TMP_DIR = fileURLToPath(new URL('../Temp/', import.meta.url))
mkdirSync(TMP_DIR, { recursive: true })

export async function clearTemp () {
  const files = await readdir(TMP_DIR, { withFileTypes: true })
  for (const file of files) {
    if (!file.isFile()) continue
    await unlink(join(TMP_DIR, file.name)).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
  }
}
