export type AgentProviderId =
  | 'claude'
  | 'codex'
  | 'copilot'
  | 'gemini'
  | 'opencode'
  | 'openclaw';

export type CharacterSizeId = 'large' | 'medium' | 'small';

export type MessageRole = 'user' | 'assistant' | 'error' | 'toolUse' | 'toolResult';

export interface AgentMessage {
  role: MessageRole;
  text: string;
}

export interface SessionCallbacks {
  onText?: (text: string) => void;
  onError?: (text: string) => void;
  onToolUse?: (toolName: string, input: Record<string, unknown>) => void;
  onToolResult?: (summary: string, isError: boolean) => void;
  onSessionReady?: () => void;
  onTurnComplete?: () => void;
  onProcessExit?: () => void;
}

export interface AgentSession {
  isRunning: boolean;
  isBusy: boolean;
  history: AgentMessage[];
  start(): void;
  send(message: string): void;
  terminate(): void;
  wire(callbacks: SessionCallbacks): void;
}

export interface WalkerConfig {
  videoName: string;
  name: string;
  accelStart: number;
  fullSpeedStart: number;
  decelStart: number;
  walkStop: number;
  walkAmountRange: [number, number];
  yOffset: number;
  flipXOffset: number;
  characterColor: string;
  positionProgress: number;
  pauseEndTime: number;
}

export interface DockArea {
  dockX: number;
  dockWidth: number;
  dockTopY: number;
  screenId: number;
}
