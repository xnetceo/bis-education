import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Request, Response } from 'express';
import { handleDirectSupabaseFallback } from './supabaseFallback.ts';

const GO_PORT = Number(process.env.GO_BACKEND_PORT || '4080');
const GO_HOST = '127.0.0.1';
const GO_BASE_URL = `http://${GO_HOST}:${GO_PORT}`;

let goProcess: ChildProcess | null = null;
let goReady = false;
let isStartingGo = false;
let goRuntimeMissing = false;

export function isGoBackendHealthy(): boolean {
  return goReady;
}

function resolveGoBinaryCommand(): { kind: 'binary' | 'go' | 'none'; cmd: string } {
  const backendDir = path.join(process.cwd(), 'backend');
  const goBinaryPath = path.join(backendDir, 'bin', 'bis-api');
  if (fs.existsSync(goBinaryPath)) {
    return { kind: 'binary', cmd: goBinaryPath };
  }
  if (fs.existsSync('/tmp/go/bin/go')) {
    return { kind: 'go', cmd: '/tmp/go/bin/go' };
  }
  if (fs.existsSync('/usr/local/go/bin/go')) {
    return { kind: 'go', cmd: '/usr/local/go/bin/go' };
  }
  try {
    const resolved = execFileSync('which', ['go'], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    if (resolved) return { kind: 'go', cmd: resolved };
  } catch {
    // Go toolchain not installed in this environment
  }
  return { kind: 'none', cmd: '' };
}

async function waitForGoReady(timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!goProcess && goRuntimeMissing) return false;
    try {
      const resp = await fetch(`${GO_BASE_URL}/api/health`, {
        signal: AbortSignal.timeout(1000),
      });
      if (resp.ok) {
        goReady = true;
        return true;
      }
    } catch {
      // keep waiting until Go binds port 4080
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

export async function spawnGoServerIfNeeded(): Promise<boolean> {
  try {
    const check = await fetch(`${GO_BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(800),
    });
    if (check.ok) {
      goReady = true;
      goRuntimeMissing = false;
      return true;
    }
  } catch {
    goReady = false;
  }

  if (goRuntimeMissing) {
    return false;
  }

  if (isStartingGo) {
    return waitForGoReady(6000);
  }

  const resolved = resolveGoBinaryCommand();
  if (resolved.kind === 'none') {
    goRuntimeMissing = true;
    goReady = false;
    console.log(
      '[Go Backend Gateway] Go kompilyatori/binary topilmadi — barcha /api/* so‘rovlari to‘g‘ridan-to‘g‘ri Node -> PostgreSQL rejimida ishlaydi.'
    );
    return false;
  }

  // Safety guard: Go's legacy platformStore still expects Supabase Cloud REST for WS/auth sessions.
  // Keep compiled binary ready at backend/bin/bis-api and opt-in explicitly via ENABLE_GO_SIDECAR=true.
  if (String(process.env.ENABLE_GO_SIDECAR || '').toLowerCase() !== 'true') {
    goReady = false;
    console.log(
      `[Go Backend Gateway] Binary tayyor (${resolved.cmd}), lekin local PostgreSQL + AI Governance + Admin uchun Node asosiy rejimda ishlamoqda (ENABLE_GO_SIDECAR=true bilan yoqiladi).`
    );
    return false;
  }

  isStartingGo = true;
  try {
    const backendDir = path.join(process.cwd(), 'backend');
    const childEnv = {
      ...process.env,
      PORT: String(GO_PORT),
      GO_PORT: String(GO_PORT),
      GO_BACKEND_PORT: String(GO_PORT),
    };

    if (resolved.kind === 'binary') {
      try {
        fs.chmodSync(resolved.cmd, 0o755);
      } catch {
        // ignore chmod errors
      }
      goProcess = spawn(resolved.cmd, [], {
        cwd: backendDir,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } else {
      goProcess = spawn(resolved.cmd, ['run', './cmd/api'], {
        cwd: backendDir,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    }

    const filterBenignGoCanceledLogs = (raw: string): string => {
      return raw
        .split(/\r?\n/)
        .filter((line) => {
          const trimmed = line.trim();
          if (!trimmed) return false;
          if (trimmed.includes('optional_table_read_warning') && trimmed.includes('context canceled')) {
            return false;
          }
          return true;
        })
        .join('\n');
    };

    goProcess.stdout?.on('data', (chunk) => {
      const text = filterBenignGoCanceledLogs(chunk.toString());
      if (text) console.log(`[Go API] ${text}`);
    });
    goProcess.stderr?.on('data', (chunk) => {
      const text = filterBenignGoCanceledLogs(chunk.toString());
      if (text) console.error(`[Go API err] ${text}`);
    });
    goProcess.on('error', (err) => {
      console.warn('[Go API unavailable, using direct Supabase mode]:', err.message);
      goReady = false;
      goRuntimeMissing = true;
      goProcess = null;
    });
    goProcess.on('exit', (code) => {
      if (code !== 0) {
        console.warn(`[Go API exited with code ${code}; falling back to direct Supabase mode]`);
      }
      goReady = false;
      goProcess = null;
    });

    return await waitForGoReady(8000);
  } catch (err) {
    console.warn('[Go Bridge] Falling back to direct Supabase mode:', err);
    goRuntimeMissing = true;
    return false;
  } finally {
    isStartingGo = false;
  }
}

export function stopGoServer() {
  if (goProcess && !goProcess.killed) {
    try {
      goProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    goProcess = null;
    goReady = false;
  }
}

type CoalescedResponse = { status: number; contentType: string; buf: Buffer };
const inFlightPlatformState = new Map<string, Promise<CoalescedResponse>>();

export async function proxyToGoBackend(req: Request, res: Response) {
  try {
    if (!goReady && !goRuntimeMissing) {
      await spawnGoServerIfNeeded();
    }

    // Direct Node -> Supabase fallback when Go sidecar is unavailable (ZERO 502 Bad Gateway)
    if (!goReady) {
      await handleDirectSupabaseFallback(req, res);
      return;
    }

    const targetUrl = `${GO_BASE_URL}${req.originalUrl}`;
    const headers: Record<string, string> = {};

    if (req.headers['content-type']) {
      headers['Content-Type'] = String(req.headers['content-type']);
    }
    if (req.headers.authorization) {
      headers['Authorization'] = String(req.headers.authorization);
    }
    if (req.headers['x-app-mode']) {
      headers['X-App-Mode'] = String(req.headers['x-app-mode']);
    }
    if (req.headers['x-forwarded-for']) {
      headers['X-Forwarded-For'] = String(req.headers['x-forwarded-for']);
    } else if (req.socket?.remoteAddress) {
      headers['X-Forwarded-For'] = req.socket.remoteAddress;
    }
    if (req.headers['user-agent']) {
      headers['User-Agent'] = String(req.headers['user-agent']);
    }

    const fetchOptions: RequestInit = {
      method: req.method,
      headers,
      signal: AbortSignal.timeout(12000),
    };

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const rawBody = (req as any).rawBody as Buffer | undefined;
      if (rawBody && rawBody.length > 0) {
        fetchOptions.body = new Uint8Array(rawBody);
      } else if (req.body && Object.keys(req.body).length > 0) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        fetchOptions.body = JSON.stringify(req.body);
      }
    }

    const executeUpstream = async (): Promise<CoalescedResponse> => {
      const upstream = await fetch(targetUrl, fetchOptions);
      const contentType = upstream.headers.get('content-type') || 'application/json';
      const buf = Buffer.from(await upstream.arrayBuffer());
      return { status: upstream.status, contentType, buf };
    };

    const isStateGet = req.method === 'GET' && req.originalUrl.split('?')[0] === '/api/platform/state';
    let result: CoalescedResponse;
    if (isStateGet && headers['Authorization']) {
      const coalesceKey = `${headers['Authorization']}|${req.originalUrl}`;
      let pending = inFlightPlatformState.get(coalesceKey);
      if (!pending) {
        pending = executeUpstream().finally(() => {
          inFlightPlatformState.delete(coalesceKey);
        });
        inFlightPlatformState.set(coalesceKey, pending);
      }
      result = await pending;
    } else {
      result = await executeUpstream();
    }

    res.status(result.status);
    res.setHeader('Content-Type', result.contentType);
    return res.send(result.buf);
  } catch (err: any) {
    // Go sidecar crashed or refused connection mid-request -> seamlessly serve via direct Supabase fallback
    goReady = false;
    try {
      await handleDirectSupabaseFallback(req, res);
      return;
    } catch (fallbackErr: any) {
      console.error('[Direct Supabase Fallback Error]:', fallbackErr?.message || err?.message);
      if (!res.headersSent) {
        return res.status(503).json({
          ok: false,
          error: "Xizmat vaqtincha band. Birozdan so'ng qayta urinib ko'ring.",
        });
      }
    }
  }
}

/**
 * Proxies incoming WebSocket Upgrade requests (/api/ws) directly over TCP to the Go WebSocket Hub.
 */
export function proxyWebSocketUpgrade(
  req: IncomingMessage,
  clientSocket: net.Socket,
  head: Buffer
) {
  const upstream = net.connect(GO_PORT, GO_HOST, () => {
    const rawHeaders: string[] = [`${req.method || 'GET'} ${req.url || '/api/ws'} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      const val = req.rawHeaders[i + 1];
      if (key.toLowerCase() === 'host') {
        rawHeaders.push(`Host: ${GO_HOST}:${GO_PORT}`);
      } else {
        rawHeaders.push(`${key}: ${val}`);
      }
    }
    rawHeaders.push('', '');
    upstream.write(rawHeaders.join('\r\n'));
    if (head && head.length > 0) {
      upstream.write(head);
    }
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });

  upstream.on('error', () => {
    try {
      clientSocket.destroy();
    } catch {
      // ignore
    }
  });
  clientSocket.on('error', () => {
    try {
      upstream.destroy();
    } catch {
      // ignore
    }
  });
}

export async function initGoBackendBridge() {
  const ready = await spawnGoServerIfNeeded();
  console.log(`[Go Backend Gateway] Ready: ${ready} on ${GO_BASE_URL}`);
  return { ready, goBaseUrl: GO_BASE_URL };
}
