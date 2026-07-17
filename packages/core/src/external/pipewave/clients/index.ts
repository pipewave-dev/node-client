import type { RestConfig } from '../configs'

export interface IssueTmpTokenResponse {
    connToken: string
    /**
     * Server-issued, HMAC-signed anonymous instance id. Only present when the
     * access token identifies an anonymous user. Must replace whatever id
     * this client was using so subsequent calls (reconnects, /lp, /lp-send)
     * are recognized as the same session — see setPipewaveID.
     */
    instanceId?: string
}

export class RestClients {
    public readonly config: RestConfig
    private pipewaveIDPromise: Promise<string>

    constructor(config: RestConfig, pipewaveIDPromise: Promise<string>) {
        this.config = config
        this.pipewaveIDPromise = pipewaveIDPromise
    }

    /**
     * Overrides the id sent as X-Pipewave-ID on subsequent requests. Called
     * after /issue-tmp-token returns a server-issued instanceId: the server
     * no longer trusts a client-chosen id for anonymous sessions (it used to
     * be forgeable/replayable — see ai-feedback/06 in pipewave-gopkg), so the
     * client must adopt whatever id the server hands back.
     */
    setPipewaveID(id: string): void {
        this.pipewaveIDPromise = Promise.resolve(id)
    }

    async getAuthHeaders(): Promise<Record<string, string>> {
        const [token, pipewaveID] = await Promise.all([
            this.config.getAccessToken(),
            this.pipewaveIDPromise,
        ])
        const additionalHeaders = this.config.additionalHeaders ? await this.config.additionalHeaders() : {}
        return {
            ...additionalHeaders,
            'Authorization': `Bearer ${token}`,
            'X-Pipewave-ID': pipewaveID,
        }
    }

    /**
     * Exchanges the access token for a temporary connection token, shared by
     * both transports (WebSocket needs connToken for /gw?tk=; long-polling
     * only needs the instanceId side effect below). This is the only place
     * an anonymous instance id gets minted server-side, so every transport
     * must call it at least once before /lp or /lp-send will accept requests.
     */
    async issueTmpToken(): Promise<IssueTmpTokenResponse> {
        const headers = await this.getAuthHeaders()
        const response = await fetch(`${this.httpBaseUrl}/issue-tmp-token`, {
            method: 'POST',
            headers,
            redirect: 'manual',
        })
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`)
        }
        const body = await response.json() as IssueTmpTokenResponse
        if (body.instanceId) {
            this.setPipewaveID(body.instanceId)
        }
        return body
    }

    get httpBaseUrl(): string {
        const scheme = this.config.insecure ? 'http' : 'https'
        return `${scheme}://${this.config.endpoint}`
    }

    get wsBaseUrl(): string {
        const scheme = this.config.insecure ? 'ws' : 'wss'
        return `${scheme}://${this.config.endpoint}`
    }
}
