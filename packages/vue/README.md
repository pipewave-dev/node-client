# @pipewave/vue

Vue 3 plugin and composables for [Pipewave](https://pipewave.dev).

```bash
npm install @pipewave/vue
```

```ts
import { createApp } from 'vue'
import { createPipewavePlugin } from '@pipewave/vue'
import App from './App.vue'

createApp(App)
  .use(createPipewavePlugin({
    backendEndpoint: 'localhost:8080/pipewave',
    insecure: true,
    getAccessToken: async () => 'alice',
  }))
  .mount('#app')
```

Then call `usePipewaveMessage`, `usePipewaveSend` and the other composables inside `<script setup>`.

`backendEndpoint` is a host with an optional path and **no scheme**; set `insecure: true` for plain `http`/`ws` in local development.

Documentation: https://pipewave.dev/docs/ · Source: https://github.com/pipewave-dev/node-client
