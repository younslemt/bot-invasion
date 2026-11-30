// Minimal typings for the `ws` package (no @types/ws available offline).
declare module 'ws' {
  import type { IncomingMessage, Server as HttpServer } from 'node:http';
  import type { EventEmitter } from 'node:events';

  export class WebSocket extends EventEmitter {
    static readonly OPEN: number;
    readonly readyState: number;
    constructor(url: string, opts?: Record<string, unknown>);
    send(data: string | Buffer, cb?: (err?: Error) => void): void;
    close(code?: number, reason?: string): void;
    terminate(): void;
    ping(): void;
    on(event: 'message', fn: (data: Buffer, isBinary: boolean) => void): this;
    on(event: 'close', fn: (code: number, reason: Buffer) => void): this;
    on(event: 'error', fn: (err: Error) => void): this;
    on(event: 'pong' | 'open', fn: () => void): this;
    on(event: string, fn: (...args: unknown[]) => void): this;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(opts: { server?: HttpServer; path?: string; maxPayload?: number; perMessageDeflate?: boolean | Record<string, unknown>; noServer?: boolean });
    readonly clients: Set<WebSocket>;
    close(cb?: () => void): void;
    on(event: 'connection', fn: (ws: WebSocket, req: IncomingMessage) => void): this;
    on(event: string, fn: (...args: unknown[]) => void): this;
  }

  export default WebSocket;
}
