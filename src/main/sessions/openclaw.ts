import * as ed from '@noble/ed25519';
import { createHash, randomUUID } from 'crypto';
import WebSocket from 'ws';
import Store from 'electron-store';
import { BaseSession } from './base';
import { getProvider } from '../../shared/provider-meta';

const store = new Store();

interface OpenClawConfig {
  gatewayURL: string;
  authToken: string;
  sessionKeyPrefix: string;
  agentId?: string;
}

function loadConfig(): OpenClawConfig {
  const env = process.env;
  return {
    gatewayURL: (store.get('openClawGatewayURL') as string) || env.OPENCLAW_GATEWAY_URL || env.CLAWDBOT_GATEWAY_URL || 'ws://localhost:3001',
    authToken: (store.get('openClawAuthToken') as string) || env.OPENCLAW_GATEWAY_TOKEN || env.CLAWDBOT_GATEWAY_TOKEN || '',
    sessionKeyPrefix: (store.get('openClawSessionPrefix') as string) || 'companion-os',
    agentId: (store.get('openClawAgentId') as string) || undefined,
  };
}

function base64Url(data: Uint8Array): string {
  return Buffer.from(data)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

class DeviceIdentity {
  deviceId: string;
  privateKey: Uint8Array;
  publicKey: Uint8Array;

  static loadOrCreate(): DeviceIdentity {
    const stored = store.get('openClawDeviceIdentity') as { privateKey: string } | undefined;
    if (stored?.privateKey) {
      const priv = Buffer.from(stored.privateKey, 'base64');
      const pub = ed.getPublicKey(priv);
      const id = createHash('sha256').update(pub).digest('hex');
      return new DeviceIdentity(id, priv, pub);
    }
    const priv = ed.utils.randomPrivateKey();
    const pub = ed.getPublicKey(priv);
    store.set('openClawDeviceIdentity', { privateKey: Buffer.from(priv).toString('base64') });
    const id = createHash('sha256').update(pub).digest('hex');
    return new DeviceIdentity(id, priv, pub);
  }

  constructor(deviceId: string, privateKey: Uint8Array, publicKey: Uint8Array) {
    this.deviceId = deviceId;
    this.privateKey = privateKey;
    this.publicKey = publicKey;
  }

  authPayload(
    clientId: string,
    clientMode: string,
    role: string,
    scopes: string[],
    signedAtMs: number,
    token: string,
    nonce?: string
  ): string {
    const version = nonce ? 'v2' : 'v1';
    const parts = [version, this.deviceId, clientId, clientMode, role, scopes.join(','), String(signedAtMs), token];
    if (version === 'v2') parts.push(nonce ?? '');
    return parts.join('|');
  }

  async sign(payload: string): Promise<string> {
    const sig = await ed.signAsync(Buffer.from(payload), this.privateKey);
    return base64Url(sig);
  }
}

export class OpenClawSession extends BaseSession {
  private ws: WebSocket | null = null;
  private config = loadConfig();
  private device = DeviceIdentity.loadOrCreate();
  private sessionKey = `${this.config.sessionKeyPrefix}:${randomUUID()}`;
  private pendingNonce?: string;
  private requestId = 0;

  start(): void {
    if (!this.config.authToken) {
      const msg = `OpenClaw token required.\n\n${getProvider('openclaw').installInstructions}`;
      this.callbacks.onError?.(msg);
      this.history.push({ role: 'error', text: msg });
      return;
    }
    this.ws = new WebSocket(this.config.gatewayURL);
    this.isRunning = true;
    this.ws.on('message', (data) => this.handleFrame(data.toString()));
    this.ws.on('close', () => {
      this.isRunning = false;
      this.isBusy = false;
      this.callbacks.onProcessExit?.();
    });
    this.ws.on('error', (err) => {
      this.callbacks.onError?.(`Connection error: ${err.message}`);
    });
  }

  send(message: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.isBusy = true;
    this.history.push({ role: 'user', text: message });
    const params: Record<string, unknown> = {
      sessionKey: this.sessionKey,
      message,
      idempotencyKey: randomUUID(),
    };
    if (this.config.agentId) params.agentId = this.config.agentId;
    this.sendRequest('chat.send', params);
  }

  terminate(): void {
    this.ws?.close();
    this.ws = null;
    this.isRunning = false;
    this.isBusy = false;
    this.callbacks.onProcessExit?.();
  }

  private sendRequest(method: string, params: Record<string, unknown>): void {
    this.requestId++;
    const frame = { type: 'req', id: `cos-${this.requestId}`, method, params };
    this.ws?.send(JSON.stringify(frame));
  }

  private handleFrame(text: string): void {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text);
    } catch {
      return;
    }
    if (json.type === 'event') this.handleEvent(json);
    else if (json.type === 'res') this.handleResponse(json);
  }

  private handleEvent(json: Record<string, unknown>): void {
    const payload = (json.payload as Record<string, unknown>) || {};
    switch (json.event) {
      case 'connect.challenge':
        this.pendingNonce = payload.nonce as string;
        void this.sendConnect();
        break;
      case 'chat':
        this.handleChat(payload);
        break;
    }
  }

  private handleChat(payload: Record<string, unknown>): void {
    switch (payload.state) {
      case 'delta': {
        const message = payload.message as Record<string, unknown>;
        const content = (message?.content as Record<string, unknown>[]) || [];
        for (const block of content) {
          if (block.type === 'text' && typeof block.text === 'string') {
            this.callbacks.onText?.(block.text);
          } else if (block.type === 'tool_use') {
            const name = String(block.name ?? 'Tool');
            const input = (block.input as Record<string, unknown>) || {};
            this.history.push({ role: 'toolUse', text: `${name}: ${JSON.stringify(input).slice(0, 80)}` });
            this.callbacks.onToolUse?.(name, input);
          }
        }
        break;
      }
      case 'final':
        this.isBusy = false;
        this.callbacks.onTurnComplete?.();
        break;
      case 'error':
        this.isBusy = false;
        this.callbacks.onError?.(String(payload.errorMessage ?? 'Chat error'));
        this.callbacks.onTurnComplete?.();
        break;
      case 'aborted':
        this.isBusy = false;
        this.callbacks.onTurnComplete?.();
        break;
    }
  }

  private handleResponse(json: Record<string, unknown>): void {
    const ok = json.ok === true;
    const payload = (json.payload as Record<string, unknown>) || {};
    if (ok && payload.type === 'hello-ok') {
      this.callbacks.onSessionReady?.();
      return;
    }
    if (!ok) {
      const error = json.error as Record<string, unknown> | undefined;
      this.callbacks.onError?.(String(error?.message ?? 'Gateway error'));
    }
  }

  private async sendConnect(): Promise<void> {
    const role = 'operator';
    const scopes = ['operator.read', 'operator.write'];
    const signedAtMs = Date.now();
    const payload = this.device.authPayload('cli', 'cli', role, scopes, signedAtMs, this.config.authToken, this.pendingNonce);
    const signature = await this.device.sign(payload);
    const params: Record<string, unknown> = {
      minProtocol: 3,
      maxProtocol: 3,
      client: { id: 'cli', version: '1.0.0', platform: process.platform, mode: 'cli' },
      role,
      scopes,
      device: {
        id: this.device.deviceId,
        publicKey: base64Url(this.device.publicKey),
        signature,
        signedAt: signedAtMs,
        ...(this.pendingNonce ? { nonce: this.pendingNonce } : {}),
      },
    };
    if (this.config.authToken) params.auth = { token: this.config.authToken };
    this.sendRequest('connect', params);
  }
}

export function saveOpenClawConfig(cfg: OpenClawConfig): void {
  store.set('openClawGatewayURL', cfg.gatewayURL);
  store.set('openClawAuthToken', cfg.authToken);
  store.set('openClawSessionPrefix', cfg.sessionKeyPrefix);
  if (cfg.agentId) store.set('openClawAgentId', cfg.agentId);
  else store.delete('openClawAgentId');
}

export function getOpenClawConfig(): OpenClawConfig {
  return loadConfig();
}
