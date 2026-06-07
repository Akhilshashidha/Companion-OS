export interface QuickAction {
  label: string;
  prompt: string;
}

export interface CharacterRole {
  title: string;
  actions: QuickAction[];
}

export const ROLES: Record<string, CharacterRole> = {
  Sunny: {
    title: 'Builder Companion',
    actions: [
      { label: 'Build App', prompt: 'Help me build an app from scratch. ' },
      { label: 'Fix Code', prompt: 'Analyze and fix the current issue. ' },
      { label: 'Launch Startup Mode', prompt: 'Help me launch a startup. Walk me through the key steps: ' },
      { label: 'Open Current Project', prompt: 'Help me open and analyze my current project. ' },
      { label: 'Generate GTM', prompt: 'Help me create a go-to-market strategy: ' },
      { label: 'Run Terminal Command', prompt: 'Run this terminal command: ' },
    ],
  },
  Sinnu: {
    title: 'Research Companion',
    actions: [
      { label: 'Research Topic', prompt: 'Research this topic in depth: ' },
      { label: 'Find Startup Ideas', prompt: 'Help me find promising startup ideas based on current market trends.' },
      { label: 'Analyze Competitor', prompt: 'Analyze this competitor: ' },
      { label: 'Daily Planning', prompt: 'Help me plan my day effectively.' },
      { label: 'Summarize', prompt: 'Summarize this: ' },
      { label: 'Ask Sinnu', prompt: '' },
    ],
  },
};
