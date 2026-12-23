import { RestClients } from './clients'
import type { RestConfig, WebsocketConfig } from './configs'
import { WebSocketService, WsStatus } from './services'
import { LongPollingService } from './services/long-polling'

class WebsocketApi {
    private static readonly SESSION_TRANSPORT_KEY = 'PIPEWAVE_TRANSPORT'

    private readonly clients: RestClients
    private readonly websocketSvc: WebSocketService
    private lpSvc: LongPollingService | null = null
    private activeTransport: 'ws' | 'lp' = 'ws'
    private useCount: number = 0
    private readonly wsConfig: WebsocketConfig
    private transportLocked: boolean = false
    private disconnectTimer: ReturnType<typeof setTimeout> | null = null
    private static readonly DISCONNECT_GRACE_MS = 3000
    private lastStatus: WsStatus | null = null

    constructor({ restConfig, websocketConfig }: { restConfig: RestConfig, websocketConfig: WebsocketConfig }) {
        if (!websocketConfig.instanceID) {
            websocketConfig.instanceID = () => Promise.resolve(randomString(8))
        }
        this.clients = new RestClients(restConfig, websocketConfig.instanceID())
        this.wsConfig = websocketConfig

        const wsConfig = this.wrapConfigForStatusChange(
            websocketConfig.enableLongPollingFallback
                ? this.wrapConfigForFallback(websocketConfig)
                : websocketConfig,
        )

        this.websocketSvc = new WebSocketService(this.clients, wsConfig)

        const forceLongPolling = typeof window !== 'undefined' && window.localStorage?.getItem('FORCE_LONG_POLLING') === 'true'
        if (forceLongPolling) {
            this.switchToLongPolling()
            return
        }

        const savedTransport = this.getSavedTransport()
        if (savedTransport === 'lp') {
            this.switchToLongPolling()
        }
    }

    /**
     * Re-reads the derived status and notifies `onStatusChange` if it moved.
     *
     * `getStatus()` is computed from the socket's `readyState` rather than
     * stored, so there is no single assignment point to hook. Instead every
     * lifecycle event that can move the status calls this, and the last-seen
     * value dedupes the events that did not actually change anything.
     */
    private emitStatusChange(): void {
        const status = this.getStatus()
        if (status === this.lastStatus) return

        this.lastStatus = status
        this.wsConfig.eventHandler.onStatusChange?.(status)?.catch(() => {})
    }

    private getSavedTransport(): 'ws' | 'lp' | null {
        if (typeof window === 'undefined') return null
        const val = window.sessionStorage?.getItem(WebsocketApi.SESSION_TRANSPORT_KEY)
        if (val === 'ws' || val === 'lp') return val
        return null
    }

    private saveTransport(transport: 'ws' | 'lp') {
        if (typeof window === 'undefined') return
        window.sessionStorage?.setItem(WebsocketApi.SESSION_TRANSPORT_KEY, transport)
        this.transportLocked = true
    }

    /**
     * Wraps the event handler so that when WS hits max retry,
     * we silently switch to Long Polling instead of surfacing onMaxRetry.
     * If transport is already locked (proven successful before), skip fallback
     * and surface onMaxRetry to the caller (suspend).
     */
    private wrapConfigForFallback(cfg: WebsocketConfig): WebsocketConfig {
        return {
            ...cfg,
            eventHandler: {
                ...cfg.eventHandler,
                onOpen: async () => {
                    this.saveTransport('ws')
                    if (cfg.eventHandler.onOpen) {
                        await cfg.eventHandler.onOpen()
                    }
                },
                onMaxRetry: async (resetRetryCount: () => void) => {
                    if (this.transportLocked) {
                        // Transport was proven, don't fallback — suspend
                        if (cfg.eventHandler.onMaxRetry) {
                            await cfg.eventHandler.onMaxRetry(resetRetryCount)
                        }
                        return
                    }
                    this.switchToLongPolling()
                },
            },
        }
    }

    /**
     * Wraps the event handler so every lifecycle event that can move the
     * connection status re-evaluates it and fires `onStatusChange`.
     *
     * The user handler still runs first, so `onStatusChange` observers see a
     * status consistent with what `onOpen`/`onClose`/... already reported.
     */
    private wrapConfigForStatusChange(cfg: WebsocketConfig): WebsocketConfig {
        const { onOpen, onClose, onError, onMaxRetry, onReconnect } = cfg.eventHandler

        return {
            ...cfg,
            eventHandler: {
                ...cfg.eventHandler,
                onOpen: async () => {
                    await onOpen?.()
                    this.emitStatusChange()
                },
                onClose: async () => {
                    await onClose?.()
                    this.emitStatusChange()
                },
                onError: async (error: Event) => {
                    await onError?.(error)
                    this.emitStatusChange()
                },
                onMaxRetry: async (resetRetryCount: () => void) => {
                    await onMaxRetry?.(resetRetryCount)
                    this.emitStatusChange()
                },
                onReconnect: async (attempt: number) => {
                    await onReconnect?.(attempt)
                    this.emitStatusChange()
                },
            },
        }
    }

    private switchToLongPolling() {
        if (this.activeTransport === 'lp') return

        this.activeTransport = 'lp'
    if (this.wsConfig.eventHandler.onTransportChange) {
            this.wsConfig.eventHandler.onTransportChange('lp')
        }

        // LP onMaxRetry falls back to the original user-provided handler
        const lpConfig: WebsocketConfig = this.wrapConfigForStatusChange({
            ...this.wsConfig,
            eventHandler: {
                ...this.wsConfig.eventHandler,
                onOpen: async () => {
                    this.saveTransport('lp')
                    if (this.wsConfig.eventHandler.onOpen) {
                        await this.wsConfig.eventHandler.onOpen()
                    }
                },
                onMaxRetry: this.wsConfig.eventHandler.onMaxRetry,
            },
        })

        this.lpSvc = new LongPollingService(this.clients, lpConfig)
        if (this.useCount > 0) {
            this.websocketSvc.close()
        }
        this.lpSvc.enableKeepAlive()
        this.lpSvc.connect()
        this.emitStatusChange()
    }

    private get activeSvc(): WebSocketService | LongPollingService {
        if (this.activeTransport === 'lp' && this.lpSvc) {
            return this.lpSvc
        }
        return this.websocketSvc
    }

    public pushUseCount(): void {
        this.useCount += 1
    }

    public popUseCount(): void {
        this.useCount -= 1
    }

    public getActiveTransport(): 'ws' | 'lp' {
        return this.activeTransport
    }

    public getStatus(): WsStatus {
        return this.activeSvc.getStatus()
    }

    public resetRetryCount() {
        if (this.activeSvc.getStatus() === WsStatus.SUSPEND) {
            this.activeSvc.resetRetryCount()
            this.emitStatusChange()
        }
    }

    public connect() {
        if (this.disconnectTimer !== null) {
            clearTimeout(this.disconnectTimer)
            this.disconnectTimer = null
        }
        if (this.useCount === 0) {
            if (this.activeTransport === 'lp' && this.lpSvc) {
                this.lpSvc.enableKeepAlive()
                this.lpSvc.connect()
            } else {
                this.websocketSvc.enableKeepAlive()
                this.websocketSvc.WsConnection()
            }
            this.emitStatusChange()
        }
        this.pushUseCount()
    }

    public disconnect() {
        this.popUseCount()
        if (this.useCount === 0) {
            this.disconnectTimer = setTimeout(() => {
                this.disconnectTimer = null
                if (this.useCount === 0) {
                    this.activeSvc.close()
                    this.emitStatusChange()
                }
            }, WebsocketApi.DISCONNECT_GRACE_MS)
        }
    }


    public reconnect() {
        this.doReconnect()
        this.emitStatusChange()
    }

    private doReconnect() {
        const forceLongPolling = typeof window !== 'undefined' && window.localStorage?.getItem('FORCE_LONG_POLLING') === 'true'

        if (forceLongPolling) {
            this.websocketSvc.close()
            if (this.activeTransport !== 'lp') {
                this.switchToLongPolling()
            } else if (this.lpSvc) {
                this.lpSvc.close()
                this.lpSvc.enableKeepAlive()
                this.lpSvc.connect()
            }
            return
        }

        // Respect the proven transport from session
        const savedTransport = this.getSavedTransport()

        if (savedTransport === 'lp') {
            // Network/browser blocks WS — stay on LP
            this.websocketSvc.close()
            if (this.activeTransport !== 'lp') {
                this.switchToLongPolling()
            } else if (this.lpSvc) {
                this.lpSvc.close()
                this.lpSvc.enableKeepAlive()
                this.lpSvc.connect()
            }
            return
        }

        // savedTransport is 'ws' or null — use WS
        if (this.activeTransport === 'lp') {
            this.lpSvc?.close()
            this.lpSvc = null
            this.activeTransport = 'ws'
        }
        this.websocketSvc.close()
        this.websocketSvc.enableKeepAlive()
        this.websocketSvc.WsConnection()
    }

    /**
     * @internal DEBUG ONLY — simulates an unintentional disconnect (e.g. WiFi → 4G).
     * Bypasses useCount — works regardless of how many hooks are subscribed.
     * WARNING: Do NOT call this in production code.
     */
    public debugForceDisconnect(): void {
        this.activeSvc.debugForceClose()
        this.emitStatusChange()
    }

    /**
     * @internal DEBUG ONLY — force-reconnects after a debugForceDisconnect().
     * Bypasses useCount.
     * WARNING: Do NOT call this in production code.
     */
    public debugForceConnect(): void {
        this.activeSvc.debugForceConnect()
        this.emitStatusChange()
    }

    public send({ id, msgType, data }: { id: string, msgType: string, data: Uint8Array }): Promise<void> {
        const result = this.activeSvc.send({ Id: id, MsgType: msgType, Data: data })
        this.wsConfig.eventHandler.onSend?.({ id, msgType, data })?.catch(() => {})
        return result
    }
}

function randomString(length: number): string {
    const chars =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const values = crypto.getRandomValues(new Uint8Array(length));
    let result = "";
    for (let i = 0; i < length; i++) {
        result += chars.charAt(values[i] % chars.length);
    }
    return result;
}


export { WebsocketApi }
