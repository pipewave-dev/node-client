// Runs inside a bundle that compat.test.ts builds once per React version.
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import * as React from 'react'
import type { WebsocketApi, WsEventHandlerUtils } from '@pipewave/core'
import {
    PipewaveDebugger,
    PipewaveErrorBoundary,
    PipewaveProvider,
    usePipewave,
    usePipewaveConnectionInfo,
    usePipewaveError,
    usePipewaveLatestMessage,
    usePipewaveMessage,
    usePipewaveMessageHistory,
} from '../src'
import { ConnectionStatusContext } from '../src/context/connectionStatusContext'
import { PipewaveWsApiContext } from '../src/context/pipewaveWsApiContext'
import { PipewaveWsEventHandlerContext } from '../src/context/pipewaveWsEventHandlerContext'

assert.equal(React.version, process.env.EXPECTED_REACT)

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
})
dom.window.Element.prototype.scrollIntoView = () => {} // not implemented by jsdom

const requests: string[] = []
globalThis.fetch = async (url) => {
    requests.push(String(url))
    return new Response('{}', { status: 500 })
}

// A React warning usually means that an API is deprecated or misused in that version.
const warnings: string[] = []
console.error = console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => arg instanceof Error ? String(arg.stack) : String(arg)).join(' '))
}

// React DOM looks for `window` when it is loaded, so it must come after jsdom.
const loadMount = async () => (await import('#mount'))

type Listener = (data: never, id: string) => Promise<void>

async function hooksUseTheLatestHandlers() {
    const { act, mount } = await loadMount()
    const messages = new Map<string, Set<Listener>>()
    const errors = new Map<string, Set<Listener>>()
    let subscriptions = 0
    let connections = 0
    const subscribe = (map: Map<string, Set<Listener>>, key: string, listener: Listener) => {
        subscriptions++
        const listeners = map.get(key) ?? new Set<Listener>()
        map.set(key, listeners)
        listeners.add(listener)
        return () => { listeners.delete(listener) }
    }
    const api = {
        connect: () => { connections++ },
        disconnect: () => { connections-- },
    } as unknown as WebsocketApi
    const handler = {
        onMsgType: (key: string, listener: Listener) => subscribe(messages, key, listener),
        onErrorType: (key: string, listener: Listener) => subscribe(errors, key, listener),
    } as unknown as WsEventHandlerUtils
    const seen: string[] = []
    let latest: ReturnType<typeof usePipewaveLatestMessage<number>> = null
    let history: ReturnType<typeof usePipewaveMessageHistory<number>> = []

    function Consumer({ revision, msgType }: { revision: number; msgType: string }) {
        usePipewave(
            { [msgType]: async () => { seen.push(`map:${revision}`) } },
            { [msgType]: async () => { seen.push(`error-map:${revision}`) } },
        )
        usePipewaveMessage(msgType, async () => { seen.push(`message:${revision}`) })
        usePipewaveError(msgType, async () => { seen.push(`error:${revision}`) })
        const currentLatest = usePipewaveLatestMessage(msgType, { decode: bytes => bytes[0] + revision })
        const currentHistory = usePipewaveMessageHistory(msgType, {
            decode: bytes => bytes[0] + revision, maxSize: 2,
        })
        React.useEffect(() => {
            latest = currentLatest
            history = currentHistory
        }, [currentLatest, currentHistory])
        return null
    }
    const tree = (revision: number, msgType: string) => (
        <PipewaveWsApiContext.Provider value={api}>
            <PipewaveWsEventHandlerContext.Provider value={handler}>
                <ConnectionStatusContext.Provider value={{ status: 'READY' as never, setStatus: () => {} }}>
                    <Consumer revision={revision} msgType={msgType} />
                </ConnectionStatusContext.Provider>
            </PipewaveWsEventHandlerContext.Provider>
        </PipewaveWsApiContext.Provider>
    )
    const emit = (key: string) => act(async () => {
        for (const listener of messages.get(key) ?? []) await listener(new Uint8Array([10]) as never, 'id')
        for (const listener of errors.get(key) ?? []) await listener('failure' as never, 'id')
    })

    const root = mount(document.createElement('div'))
    await act(async () => { root.render(tree(1, 'first')) })
    assert.equal(connections, 5)
    assert.equal(subscriptions, 6)
    await emit('first')
    assert.equal(latest!.data, 11)

    // New handlers without new subscriptions.
    await act(async () => { root.render(tree(2, 'first')) })
    assert.equal(subscriptions, 6)
    assert.equal(connections, 5)
    seen.length = 0
    await emit('first')
    assert.deepEqual([...seen].sort(), ['error-map:2', 'error:2', 'map:2', 'message:2'])
    assert.equal(latest!.data, 12)
    await emit('first')
    assert.deepEqual(history.map(entry => entry.data), [12, 12])

    // A new message type replaces the subscriptions.
    await act(async () => { root.render(tree(3, 'second')) })
    assert.equal(subscriptions, 12)
    seen.length = 0
    await emit('first')
    assert.deepEqual(seen, [])
    await emit('second')
    assert.equal(latest!.data, 13)

    await act(async () => { root.unmount() })
    assert.equal(connections, 0)
    const left = [...messages.values(), ...errors.values()].reduce((sum, set) => sum + set.size, 0)
    assert.equal(left, 0)
}

async function providerAndDebuggerRender() {
    const { act, mount } = await loadMount()
    const config = {
        backendEndpoint: 'localhost:9/pipewave',
        insecure: true,
        getAccessToken: async () => 'alice',
    }
    function Status() {
        usePipewaveMessage('ECHO_RES', async () => {})
        const { status } = usePipewaveConnectionInfo()
        return <p id="status">{String(status)}</p>
    }
    const root = mount(document.querySelector('#root')!)
    await act(async () => {
        root.render(
            <PipewaveErrorBoundary fallback={<p>failed</p>}>
                <PipewaveProvider config={config}>
                    <Status />
                    <PipewaveDebugger />
                </PipewaveProvider>
            </PipewaveErrorBoundary>,
        )
    })
    await act(() => new Promise(resolve => setTimeout(resolve, 100)))
    assert.deepEqual(requests.slice(0, 1), ['http://localhost:9/pipewave/issue-tmp-token'])
    // The answer was a 500, so the status must have moved and reached the component.
    assert.equal(document.querySelector('#status')?.textContent, 'SUSPEND')

    const toggle = [...document.querySelectorAll<HTMLElement>('body > div')]
        .find(element => element.textContent === '🐛 PW')
    assert.ok(toggle, 'the debugger button is missing')
    await act(async () => { toggle.click() })
    assert.match(document.body.textContent ?? '', /Pipewave Debug/)
    await act(async () => { root.unmount() })
    assert.equal(document.body.textContent, '')
}

async function main() {
    await hooksUseTheLatestHandlers()
    await providerAndDebuggerRender()
    assert.deepEqual(warnings.filter(w => /react|warning/i.test(w)), [])
}

// Schedulers and retry timers keep Node alive, so end the process explicitly.
main().then(
    () => process.exit(0),
    (error) => {
        process.stderr.write(`${(error as Error).stack}\n${warnings.join('\n')}\n`)
        process.exit(1)
    },
)
