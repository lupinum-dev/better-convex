// Checks the built site; `pnpm build` runs it. Every page must be in llms.txt and answer as
// Markdown, and its old address must lead to it: published packages link the old addresses in
// READMEs, comments and agent docs.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

const content = new URL('../content/docs/', import.meta.url)
const server = fileURLToPath(new URL('../.output/server/index.mjs', import.meta.url))

// Pages are rendered on request, and Vercel's build output has no server to start. CI checks the
// same commit.
if (process.env.VERCEL === '1') process.exit(0)
if (!existsSync(server)) throw new Error(`${server} is missing. Run nuxt build first.`)

const redirects = [
  ['/docs/', '/docs/introduction'],
  ['/raw/docs.md', '/docs/documentation.md'],
  ['/sitemap_index.xml', '/sitemap.xml'],
  ['/mcp', '/__ginko/docs-mcp'],
]
const files = readdirSync(content, { recursive: true }).filter((file) => file.endsWith('.md'))
const pages = files.map((file) => {
  if (/[\\/]/.test(file)) throw new Error(`docs/content/docs must stay flat: ${file}`)
  const page = `/docs/${file.replace(/^\d+\.|\.md$/g, '')}`
  const matter = readFileSync(new URL(file, content), 'utf8').split('\n---\n')[0]
  const old = /^\$redirectFrom:\n((?: {2}- .+\n?)+)/m.exec(matter)?.[1].match(/\/docs\/\S+/g) ?? []
  for (const from of old) redirects.push([from, page])
  // The first old address is the page's folder address, which also had a Markdown version.
  if (old[0]) redirects.push([`/raw${old[0]}.md`, `${page}.md`])
  return page
})

const port = await new Promise((resolve, reject) => {
  const probe = createServer()
    .once('error', reject)
    .listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
})
const origin = `http://127.0.0.1:${port}`
const child = spawn(process.execPath, [server], {
  env: { ...process.env, NITRO_PORT: String(port), NITRO_HOST: '127.0.0.1' },
  stdio: 'inherit',
})

try {
  await waitFor(origin)
  const failures = []
  const llms = await (await fetch(`${origin}/llms.txt`)).text()
  for (const page of pages) {
    const response = await fetch(`${origin}${page}.md`)
    if (response.status !== 200) failures.push(`${page}.md answered ${response.status}`)
    if (!llms.includes(`${page}.md)`)) failures.push(`${page} is missing in llms.txt`)
  }
  for (const [from, to] of redirects) {
    const response = await fetch(origin + from, { redirect: 'manual' })
    const location = response.headers.get('location')
    if (![301, 308].includes(response.status) || location !== to)
      failures.push(`${from} answered ${response.status} ${location}, not a redirect to ${to}`)
  }
  if (failures.length) throw new Error(failures.join('\n'))
  console.log(`Checked ${pages.length} pages and ${redirects.length} old addresses.`)
} finally {
  child.kill()
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(url)
      return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`The docs server did not answer at ${url}.`)
}
