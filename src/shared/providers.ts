import type { AgentProviderId, AgentSession } from './types';
import { PROVIDERS, getProvider } from './provider-meta';
import { findBinary } from '../main/shell-environment';
import Store from 'electron-store';

export { PROVIDERS, getProvider };

const store = new Store();
const availability = new Map<AgentProviderId, boolean>();

export async function detectAvailableProviders(): Promise<void> {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  for (const p of PROVIDERS) {
    if (p.id === 'openclaw') {
      const token =
        (store.get('openClawAuthToken') as string) ||
        process.env.OPENCLAW_GATEWAY_TOKEN ||
        process.env.CLAWDBOT_GATEWAY_TOKEN ||
        '';
      availability.set(p.id, token.length > 0);
      continue;
    }
    const path = await findBinary(p.binaryName, [
      `${home}/.local/bin/${p.binaryName}`,
      `${home}/.claude/local/bin/${p.binaryName}`,
      `${home}/.npm-global/bin/${p.binaryName}`,
    ]);
    availability.set(p.id, path !== null);
  }
}

export function isProviderAvailable(id: AgentProviderId): boolean {
  return availability.get(id) ?? false;
}

export function firstAvailableProvider(): AgentProviderId {
  for (const p of PROVIDERS) {
    if (isProviderAvailable(p.id)) return p.id;
  }
  return 'claude';
}

export function createSession(id: AgentProviderId, systemPrompt?: string): AgentSession {
  // Lazy require avoids circular imports at module load
  switch (id) {
    case 'claude':
      return new (require('../main/sessions/claude').ClaudeSession)(systemPrompt);
    case 'codex':
      return new (require('../main/sessions/codex').CodexSession)();
    case 'copilot':
      return new (require('../main/sessions/copilot').CopilotSession)();
    case 'gemini':
      return new (require('../main/sessions/gemini').GeminiSession)();
    case 'opencode':
      return new (require('../main/sessions/opencode').OpenCodeSession)();
    case 'openclaw':
      return new (require('../main/sessions/openclaw').OpenClawSession)();
  }
}

export function titleString(id: AgentProviderId, format: 'uppercase' | 'lowercaseTilde' | 'capitalized'): string {
  const name = getProvider(id).displayName;
  switch (format) {
    case 'uppercase':
      return name.toUpperCase();
    case 'lowercaseTilde':
      return name.toLowerCase();
    default:
      return name;
  }
}
