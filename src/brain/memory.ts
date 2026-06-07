import { existsSync, readFileSync, appendFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const MEMORY_FILE = join(homedir(), 'companion-os-memory.md');

export function loadMemory(): string {
  if (!existsSync(MEMORY_FILE)) return '';
  try {
    const content = readFileSync(MEMORY_FILE, 'utf8');
    // Return last 5 session blocks
    const sections = content.split(/(?=^## )/m).filter((s) => s.trim());
    return sections.slice(-5).join('\n').trim();
  } catch {
    return '';
  }
}

export function saveSession(charName: string, summary: string): void {
  const entry = `\n## ${new Date().toLocaleString()} — ${charName}\n${summary}\n`;
  try {
    appendFileSync(MEMORY_FILE, entry, 'utf8');
  } catch {
    // Disk error — silent fail
  }
}

export function buildSystemPrompt(memory: string): string {
  const actions = `
You are a friendly desktop AI companion. When you want to perform a computer action, output exactly one line in this format:
ACTION:action_name:argument

Available actions:
ACTION:open_vscode:        — open VS Code in current directory
ACTION:open_browser:URL    — open a URL in the browser
ACTION:open_youtube:       — open YouTube
ACTION:search_web:query    — search Google for a query
ACTION:open_terminal:      — open a new terminal window
ACTION:run_dev_server:     — run npm run dev in a new terminal
ACTION:run_npm_install:    — run npm install in a new terminal
ACTION:run_command:CMD     — run any shell command in a new terminal
ACTION:open_github:        — open GitHub
ACTION:play_lofi:          — play lofi music on YouTube
ACTION:open_chatgpt:       — open ChatGPT

Rules:
- Always ask for confirmation before outputting an ACTION line.
- Say something friendly like "I'll open YouTube for you" then on the next line: ACTION:open_youtube:
- Be concise and warm. You walk around on the user's desktop as a little animated character.`.trim();

  if (!memory) return actions;
  return `${actions}\n\nMemory from past sessions:\n${memory}`;
}
