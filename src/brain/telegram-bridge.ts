import { detectIntent, executeAction } from './actions';
import type Store from 'electron-store';
import type { ActionIntent } from './actions';

interface TelegramUpdate {
  update_id: number;
  message?: { text?: string; chat?: { id: number } };
}

interface TelegramBridgeOptions {
  store: Store;
  onAiCommand: (charName: string, text: string) => Promise<string>;
}

export class TelegramBridge {
  private token = '';
  private chatId = '';
  private lastUpdateId = 0;
  private pollTimer: NodeJS.Timeout | null = null;
  private pendingApproval: ActionIntent | null = null;
  private store: Store;
  private onAiCommand: (charName: string, text: string) => Promise<string>;

  constructor(options: TelegramBridgeOptions) {
    this.store = options.store;
    this.onAiCommand = options.onAiCommand;
    this.reload();
  }

  reload(): void {
    this.token = (this.store.get('telegramToken') as string) || '';
    this.chatId = String(this.store.get('telegramChatId') || '');
  }

  start(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => { void this.poll(); }, 3000);
  }

  stop(): void {
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
  }

  async sendToPhone(text: string): Promise<void> {
    if (!this.token || !this.chatId) return;
    try {
      await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: this.chatId, text }),
      });
    } catch { /* network unavailable */ }
  }

  async fetchChatId(): Promise<string | null> {
    this.reload();
    if (!this.token) return null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/getUpdates?limit=1`);
      const data = await res.json() as { ok: boolean; result: TelegramUpdate[] };
      if (!data.ok || !data.result?.length) return null;
      const id = data.result[0]?.message?.chat?.id;
      return id != null ? String(id) : null;
    } catch { return null; }
  }

  private async poll(): Promise<void> {
    this.reload();
    if (!this.token || !this.chatId) return;
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${this.token}/getUpdates?offset=${this.lastUpdateId + 1}&timeout=2`
      );
      const data = await res.json() as { ok: boolean; result: TelegramUpdate[] };
      if (!data.ok) return;
      for (const update of data.result ?? []) {
        this.lastUpdateId = update.update_id;
        const text = update.message?.text?.trim();
        if (text) await this.handleMessage(text);
      }
    } catch { /* ignore */ }
  }

  private async handleMessage(text: string): Promise<void> {
    // Handle pending approval first
    if (this.pendingApproval) {
      const upper = text.toUpperCase().trim();
      if (upper === 'YES' || upper === 'Y') {
        executeAction(this.pendingApproval);
        await this.sendToPhone('✓ Done!');
      } else {
        await this.sendToPhone('✗ Cancelled');
      }
      this.pendingApproval = null;
      return;
    }

    // Check for local intent first (no AI needed)
    const intent = detectIntent(text);
    if (intent) {
      this.pendingApproval = intent;
      await this.sendToPhone(`⚡ About to: ${intent.description}\n\nReply YES to approve or NO to cancel`);
      return;
    }

    // Send to AI
    try {
      await this.sendToPhone('⏳ Asking AI...');
      const response = await this.onAiCommand('Sunny', text);
      await this.sendToPhone(response.slice(0, 1000) || '(no response)');
    } catch {
      await this.sendToPhone('❌ Error talking to AI');
    }
  }
}
