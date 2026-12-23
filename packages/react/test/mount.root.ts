// React 18 and newer: createRoot. `act` moved from react-dom to react in 18.3.
import * as React from 'react'
import { createRoot } from 'react-dom/client'

export const act = React.act as unknown as (run: () => unknown) => Promise<void>

export const mount = (container: Element) => createRoot(container)
