# @pipewave/vanilla

Pipewave client for plain JavaScript and TypeScript, without a framework.

```bash
npm install @pipewave/vanilla
```

```ts
import { createPipewave } from '@pipewave/vanilla'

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
