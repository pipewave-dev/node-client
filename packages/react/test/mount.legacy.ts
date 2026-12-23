// React 17: ReactDOM.render, no concurrent root.
import type { ReactElement } from 'react'
import * as ReactDOM from 'react-dom'
import { act as legacyAct } from 'react-dom/test-utils'

type Legacy = {
    render(element: ReactElement, container: Element): void
    unmountComponentAtNode(container: Element): boolean
}
const { render, unmountComponentAtNode } = ReactDOM as unknown as Legacy

export const act = legacyAct as unknown as (run: () => unknown) => Promise<void>

export function mount(container: Element) {
    return {
        render: (element: ReactElement) => render(element, container),
        unmount: () => { unmountComponentAtNode(container) },
    }
}
