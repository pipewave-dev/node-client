# Pipewave Client SDK

Monorepo for the Pipewave client SDK, split by concern so the transport/runtime stays framework-agnostic and each framework adapter can evolve independently.

## Packages

- `@pipewave/core`: transport, config, schema helpers, and framework-neutral client/runtime APIs.
- `@pipewave/react`: provider, hooks, and debugger UI for React 17 to 20.
- `@pipewave/vue`: Vue plugin and composables.
- `@pipewave/vanilla`: thin vanilla adapter that re-exports the framework-neutral client API from `@pipewave/core`.

## Development

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm dev
```

The root Vite app is a lightweight playground that imports the workspace packages through their public package names, so it acts as a consumer-facing integration check while developing the SDK.

## Tests

```bash
pnpm test
```

The tests of `@pipewave/react` run one suite against React 17, 18, 19.0 and the version in
the root `package.json`. The older versions are installed as aliases such as `react-17`, so
pnpm prints an unmet peer warning for them. That is expected.

To keep React 17 working, `@pipewave/react` must not use `useEffectEvent` or other newer
hooks, and must not import `react/jsx-runtime`. Its build uses the classic JSX transform for
this reason. Use `useStableEvent` for callbacks that must stay current without a new
subscription.
