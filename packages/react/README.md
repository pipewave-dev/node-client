# @pipewave/react

Provider, hooks and debugger for [Pipewave](https://pipewave.dev). Works with React 17 to 20.

```bash
npm install @pipewave/react
```

```tsx
import { PipewaveProvider, usePipewaveMessage, usePipewaveSend } from '@pipewave/react'

const config = {
  backendEndpoint: 'localhost:8080/pipewave',
  insecure: true,
  getAccessToken: async () => 'alice',
}

function Echo() {
  const { send } = usePipewaveSend()
  usePipewaveMessage('ECHO_RES', async (data) => console.log(new TextDecoder().decode(data)))
  const onClick = () =>
    send({ id: crypto.randomUUID(), msgType: 'ECHO_REQ', data: new TextEncoder().encode('hi') })
      .catch(console.error) // rejects while disconnected
  return <button onClick={onClick}>Send</button>
}

export const App = () => (
  <PipewaveProvider config={config}><Echo /></PipewaveProvider>
)
```

`backendEndpoint` is a host with an optional path and **no scheme**; set `insecure: true` for plain `http`/`ws` in local development.

Documentation: https://pipewave.dev/docs/ · Source: https://github.com/pipewave-dev/node-client
