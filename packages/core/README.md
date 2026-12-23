# @pipewave/core

Framework-agnostic client runtime, transport and schema helpers for [Pipewave](https://pipewave.dev). Most apps should install an adapter instead: `@pipewave/react`, `@pipewave/vue` or `@pipewave/vanilla`.

```bash
npm install @pipewave/core
```

```ts
import { createPipewave } from '@pipewave/core'

const pw = createPipewave({
  backendEndpoint: 'localhost:8080/pipewave',
  insecure: true,
  getAccessToken: async () => 'alice',
})
pw.onMessage('ECHO_RES', async (data) => console.log(new TextDecoder().decode(data)))
pw.onStatusChange(async (status) => {
  if (status === 'READY') {
    await pw.send({ id: crypto.randomUUID(), msgType: 'ECHO_REQ', data: new TextEncoder().encode('hi') })
  }
})
pw.connect()
```

`backendEndpoint` is a host with an optional path and **no scheme**; set `insecure: true` for plain `http`/`ws` in local development.

Documentation: https://pipewave.dev/docs/ · Source: https://github.com/pipewave-dev/node-client
