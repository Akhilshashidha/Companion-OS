import type { AgentMessage, AgentSession, SessionCallbacks } from '../../shared/types';

export abstract class BaseSession implements AgentSession {
  isRunning = false;
  isBusy = false;
  history: AgentMessage[] = [];
  protected callbacks: SessionCallbacks = {};

  wire(callbacks: SessionCallbacks): void {
    this.callbacks = callbacks;
  }

  abstract start(): void;
  abstract send(message: string): void;
  abstract terminate(): void;
}
