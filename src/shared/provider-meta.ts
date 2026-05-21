import type { AgentProviderId } from './types';

export interface ProviderInfo {
  id: AgentProviderId;
  displayName: string;
  binaryName: string;
  installInstructions: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'claude',
    displayName: 'Claude',
    binaryName: 'claude',
    installInstructions:
      'To install, run in Terminal:\n  curl -fsSL https://claude.ai/install.sh | sh\n\nOr download from https://claude.ai/download',
  },
  {
    id: 'codex',
    displayName: 'Codex',
    binaryName: 'codex',
    installInstructions: 'To install:\n  npm install -g @openai/codex',
  },
  {
    id: 'copilot',
    displayName: 'Copilot',
    binaryName: 'copilot',
    installInstructions:
      'To install:\n  brew install copilot-cli\n\nOr: npm install -g @github/copilot-cli',
  },
  {
    id: 'gemini',
    displayName: 'Gemini',
    binaryName: 'gemini',
    installInstructions:
      'To install:\n  npm install -g @google/gemini-cli\n\nThen authenticate:\n  gemini auth',
  },
  {
    id: 'opencode',
    displayName: 'OpenCode',
    binaryName: 'opencode',
    installInstructions: 'To install:\n  curl -fsSL https://opencode.ai/install | bash',
  },
  {
    id: 'openclaw',
    displayName: 'OpenClaw',
    binaryName: 'openclaw',
    installInstructions:
      'OpenClaw is a self-hosted AI gateway.\n\nInstall: npm install -g openclaw\nStart:   openclaw gateway run\n\nDocs: https://docs.openclaw.ai',
  },
];

export function getProvider(id: AgentProviderId): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}
