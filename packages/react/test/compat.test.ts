import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, describe, test } from 'node:test'
import { promisify } from 'node:util'
import { build } from 'esbuild'
import { build as viteBuild } from 'vite'

const run = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)

// The oldest supported major, the gap below 19.2 that once needed a newer API, and the
// version this repository develops with. `alias` is the suffix of the devDependency.
const VERSIONS = [
    { alias: '-17', mount: 'legacy' },
    { alias: '-18', mount: 'root' },
    { alias: '-19.0', mount: 'root' },
    { alias: '', mount: 'root' },
]

describe('React compatibility', { concurrency: true }, () => {
    let dir: string
    // Inside the package, so that the bundle resolves jsdom from here.
    before(async () => { dir = await mkdtemp(join(root, 'node_modules/.compat-')) })
    after(() => rm(dir, { recursive: true, force: true }))

    for (const { alias, mount } of VERSIONS) {
        const { version } = require(`react${alias}/package.json`) as { version: string }
        test(`React ${version}`, async () => {
            const outfile = join(dir, `suite${alias || '-latest'}.cjs`)
            await build({
                absWorkingDir: root,
                entryPoints: ['test/suite.tsx'],
                outfile,
                bundle: true,
                platform: 'node',
                format: 'cjs',
                jsx: 'transform',
                external: ['jsdom'],
                inject: ['test/react-global.ts'],
                alias: {
                    react: `react${alias}`,
                    'react-dom': `react-dom${alias}`,
                    '#mount': `./test/mount.${mount}.ts`,
                    '@pipewave/core': '../core/src/index.ts',
                },
                logLevel: 'error',
            })
            await run(process.execPath, [outfile], {
                timeout: 30_000,
                env: { ...process.env, NODE_ENV: 'development', EXPECTED_REACT: version },
            })
        })
    }
})

test('the package imports nothing that React 17 cannot resolve', async () => {
    const result = await viteBuild({
        configFile: join(root, 'vite.config.ts'),
        root,
        logLevel: 'silent',
        build: { write: false },
    })
    const outputs = (Array.isArray(result) ? result : [result]) as { output: { type: string; imports?: string[] }[] }[]
    const imports = outputs.flatMap(o => o.output).flatMap(o => o.imports ?? [])
    // react/jsx-runtime has no `exports` entry before React 18, so webpack 5 and Node fail on it.
    assert.deepEqual([...new Set(imports)].sort(), ['@pipewave/core', 'react', 'react-dom'])
})

test('peer dependencies cover React 17 to 20', async () => {
    const { peerDependencies } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
    const range = '^17.0.0 || ^18.0.0 || ^19.0.0 || ^20.0.0'
    assert.deepEqual(peerDependencies, { react: range, 'react-dom': range })
})
