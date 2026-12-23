import { useState, useEffect, type ReactNode } from 'react'
import type { WebsocketApi, WsEventHandlerUtils, WsStatus } from '@pipewave/core'
import { ConnectionStatusContext } from './connectionStatusContext'

interface Props {
    wsApi: WebsocketApi
    wsHandler: WsEventHandlerUtils
    children: ReactNode
}

export function ConnectionStatusProvider({ wsApi, wsHandler, children }: Props) {
    const [status, setStatus] = useState<WsStatus>(wsApi.getStatus())

    useEffect(() => {
        // The core transport emits onStatusChange (already deduped) whenever the
        // derived status moves, so we just mirror it into React state.
        return wsHandler.setOnStatusChange(async () => {
            setStatus(wsApi.getStatus())
        })
    }, [wsApi, wsHandler])

    return (
        <ConnectionStatusContext.Provider value={{ status, setStatus }}>
            {children}
        </ConnectionStatusContext.Provider>
    )
}
