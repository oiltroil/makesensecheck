import { readFileSync, writeFileSync, cpSync, existsSync, rmSync } from 'node:fs'

const page = readFileSync('out/index.html', 'utf8')
  .replaceAll('"/_next/', '"./_next/')
  .replace('"assetPrefix":""', '"assetPrefix":"./"')

if (existsSync('../docs/_next')) {
  rmSync('../docs/_next', { recursive: true, force: true })
}
cpSync('out/_next', '../docs/_next', { recursive: true })
writeFileSync('../docs/index.html', page)
