import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const AI_ENGINE_PORT = Number(process.env.AI_ENGINE_PORT || '8001');
const AI_ENGINE_HOST = '127.0.0.1';
const AI_ENGINE_BASE_URL = `http://${AI_ENGINE_HOST}:${AI_ENGINE_PORT}`;

let aiProcess: ChildProcess | null = null;
let aiEngineReady = false;
let activeEngineName: 'rust-ai-router' | 'python-ai-router' | 'node-fallback' = 'node-fallback';
let startingPromise: Promise<boolean> | null = null;

async function waitForAiEngine(timeoutMs = 5000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const resp = await fetch(`${AI_ENGINE_BASE_URL}/health`, {
        signal: AbortSignal.timeout(1200),
      });
      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        aiEngineReady = true;
        activeEngineName =
          data?.engine === 'rust-ai-router' ? 'rust-ai-router' : 'python-ai-router';
        return true;
      }
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 140));
  }
  return false;
}

export async function initAiEngineBridge(): Promise<{
  ready: boolean;
  engine: string;
  baseUrl: string;
}> {
  // Check if already running
  try {
    const check = await fetch(`${AI_ENGINE_BASE_URL}/health`, {
      signal: AbortSignal.timeout(1000),
    });
    if (check.ok) {
      const d: any = await check.json().catch(() => ({}));
      aiEngineReady = true;
      activeEngineName =
        d?.engine === 'rust-ai-router' ? 'rust-ai-router' : 'python-ai-router';
      console.log(`[AI Engine Bridge] Connected to running ${activeEngineName} on ${AI_ENGINE_BASE_URL}`);
      return { ready: true, engine: activeEngineName, baseUrl: AI_ENGINE_BASE_URL };
    }
  } catch {
    aiEngineReady = false;
  }

  if (startingPromise) {
    const ready = await startingPromise;
    return { ready, engine: activeEngineName, baseUrl: AI_ENGINE_BASE_URL };
  }

  startingPromise = (async () => {
    const cwd = process.cwd();
    const rustBinary = path.join(cwd, 'ai-engine', 'rust', 'target', 'release', 'bis-ai-router');
    const pythonEntry = path.join(cwd, 'ai-engine', 'python', 'server.py');

    const childEnv = {
      ...process.env,
      AI_ENGINE_PORT: String(AI_ENGINE_PORT),
      AI_ENGINE_HOST,
    };

    try {
      if (fs.existsSync(pythonEntry)) {
        aiProcess = spawn('python3', [pythonEntry], {
          cwd: path.dirname(pythonEntry),
          env: childEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } else if (fs.existsSync(rustBinary)) {
        try {
          fs.chmodSync(rustBinary, 0o755);
        } catch {
          // ignore
        }
        aiProcess = spawn(rustBinary, [], {
          cwd: path.dirname(rustBinary),
          env: childEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } else {
        return false;
      }

      aiProcess.stdout?.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg) console.log(msg);
      });
      aiProcess.stderr?.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg) console.error(`[AI Engine err] ${msg}`);
      });
      aiProcess.on('exit', () => {
        aiEngineReady = false;
        aiProcess = null;
      });
      aiProcess.on('error', (err) => {
        console.error('[AI Engine spawn error]:', err.message);
        aiEngineReady = false;
        aiProcess = null;
      });

      const ok = await waitForAiEngine(5000);
      console.log(`[AI Engine Bridge] Ready: ${ok} (${activeEngineName}) on ${AI_ENGINE_BASE_URL}`);
      return ok;
    } catch (err: any) {
      console.error('[AI Engine Bridge] Startup failed:', err?.message || err);
      return false;
    } finally {
      startingPromise = null;
    }
  })();

  const ready = await startingPromise;
  return { ready, engine: activeEngineName, baseUrl: AI_ENGINE_BASE_URL };
}

export function stopAiEngineServer() {
  if (aiProcess && !aiProcess.killed) {
    try {
      aiProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    aiProcess = null;
    aiEngineReady = false;
  }
}

export function getAiEngineStatus() {
  return {
    ready: aiEngineReady,
    engine: activeEngineName,
    baseUrl: AI_ENGINE_BASE_URL,
  };
}

export async function forwardToAiEngine(
  endpoint: '/v1/ai/chat' | '/v1/ai/grade-test' | '/v1/ai/route-preview',
  payload: Record<string, any>
): Promise<{ status: number; data: any } | null> {
  if (!aiEngineReady) {
    await initAiEngineBridge();
  }
  if (!aiEngineReady) return null;

  try {
    const resp = await fetch(`${AI_ENGINE_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(26000),
    });
    const data = await resp.json().catch(() => ({}));
    return { status: resp.status, data };
  } catch {
    aiEngineReady = false;
    return null;
  }
}
