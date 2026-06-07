// Safe passive wake-word listener — NO continuous mode, NO infinite restart loops.
// Architecture: short 5s listen windows with 1s gaps between them.
export {};

declare global {
  interface Window {
    voice: {
      wakeWord: (charName: string) => void;
      command: (charName: string, text: string) => void;
      timeout: (charName: string) => void;
      notAvailable: () => void;
      onForceListen: (cb: (charName: string) => void) => void;
    };
  }
}

const PASSIVE_WINDOW_MS = 5000;  // how long each passive listen window lasts
const GAP_BETWEEN_MS   = 1000;  // silent gap between windows
const COMMAND_TIMEOUT_MS = 6000; // how long to wait for a command after wake word

const WAKE_PATTERNS: { re: RegExp; char: string }[] = [
  { re: /\bhey\s+sunny\b/i, char: 'Sunny' },
  { re: /\bhey\s+sinnu\b/i, char: 'Sinnu' },
  { re: /\bhey\s+sinny\b/i, char: 'Sinnu' },
  { re: /\bhey\s+sini\b/i,  char: 'Sinnu' },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

console.log('[voice] SpeechRecognition:', (window as any).SpeechRecognition);
console.log('[voice] webkitSpeechRecognition:', (window as any).webkitSpeechRecognition);
console.log('[voice] SR resolved to:', SR);

if (!SR) {
  console.error('[voice] SpeechRecognition NOT available — voice disabled');
  window.voice.notAvailable();
} else {
  type State = 'idle' | 'passive' | 'switching' | 'command';
  let state: State = 'idle';
  let awaitingChar = '';

  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let scheduleTimer: ReturnType<typeof setTimeout> | null = null;
  let errorCount = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rec: any = new SR();
  // continuous = false is the default — each session handles ONE utterance or window
  rec.continuous = false;
  rec.interimResults = false;
  rec.lang = 'en-US';
  rec.maxAlternatives = 1;

  function clearTimers(): void {
    if (stopTimer)     { clearTimeout(stopTimer);     stopTimer = null; }
    if (scheduleTimer) { clearTimeout(scheduleTimer); scheduleTimer = null; }
  }

  function schedulePassive(): void {
    if (state !== 'idle') return;
    clearTimers();
    scheduleTimer = setTimeout(startPassive, GAP_BETWEEN_MS);
  }

  function startPassive(): void {
    if (state !== 'idle') return;
    scheduleTimer = null;
    state = 'passive';
    console.log('[voice] startPassive — calling rec.start()');
    try {
      rec.start();
      console.log('[voice] rec.start() OK');
    } catch (err) {
      console.error('[voice] rec.start() threw:', err);
      state = 'idle';
      schedulePassive();
      return;
    }
    // Auto-stop the passive window after PASSIVE_WINDOW_MS
    stopTimer = setTimeout(() => {
      stopTimer = null;
      if (state === 'passive') {
        console.log('[voice] passive window expired — stopping');
        try { rec.stop(); } catch { /* ignore */ }
      }
    }, PASSIVE_WINDOW_MS);
  }

  function startCommand(charName: string): void {
    if (state !== 'idle') return;
    clearTimers();
    awaitingChar = charName;
    state = 'command';
    console.log('[voice] startCommand for', charName);
    try {
      rec.start();
      console.log('[voice] command rec.start() OK');
    } catch (err) {
      console.error('[voice] command rec.start() threw:', err);
      state = 'idle';
      schedulePassive();
      return;
    }
    // Timeout if user doesn't speak
    stopTimer = setTimeout(() => {
      stopTimer = null;
      if (state === 'command') {
        window.voice.timeout(awaitingChar);
        try { rec.stop(); } catch { /* ignore */ }
      }
    }, COMMAND_TIMEOUT_MS);
  }

  function detectWakeWord(text: string): { char: string; remainder: string } | null {
    for (const { re, char } of WAKE_PATTERNS) {
      const m = text.match(re);
      if (m) {
        return { char, remainder: text.slice(m.index! + m[0].length).trim() };
      }
    }
    return null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rec.onresult = (e: any) => {
    errorCount = 0; // reset on success
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i];
      const text: string = (result[0]?.transcript ?? '').trim();
      console.log(`[voice] onresult state=${state} text="${text}"`);
      if (!text) continue;

      if (state === 'passive') {
        const detected = detectWakeWord(text);
        if (detected) {
          console.log('[voice] WAKE WORD detected for', detected.char, 'remainder:', detected.remainder);
          clearTimers();
          if (detected.remainder.length > 2) {
            // "Hey Sunny open YouTube" — wake + command in one utterance
            state = 'idle';
            window.voice.command(detected.char, detected.remainder);
            schedulePassive();
          } else {
            // "Hey Sunny" alone — stop passive, enter command mode
            state = 'switching';
            awaitingChar = detected.char;
            window.voice.wakeWord(detected.char);
            try { rec.stop(); } catch { /* onend will handle transition */ }
          }
        }
        // If no wake word: recognition ends naturally, onend resumes passive

      } else if (state === 'command') {
        // Got a command utterance
        console.log('[voice] COMMAND heard:', text);
        clearTimers();
        const charName = awaitingChar;
        state = 'idle';
        window.voice.command(charName, text);
        try { rec.stop(); } catch { /* onend resumes passive */ }
      }
    }
  };

  rec.onend = () => {
    console.log('[voice] onend state=', state);
    clearTimers();

    if (state === 'switching') {
      // Passive session ended after wake word — start command session now
      state = 'idle';
      setTimeout(() => startCommand(awaitingChar), 200);
    } else {
      // Passive or command session ended normally
      state = 'idle';
      schedulePassive();
    }
  };

  rec.onerror = (e: { error: string }) => {
    console.error('[voice] onerror:', e.error, 'errorCount so far:', errorCount + 1);
    clearTimers();
    state = 'idle';
    errorCount += 1;

    // If too many consecutive errors, give up (microphone not available)
    if (errorCount >= 5) {
      window.voice.notAvailable();
      return;
    }

    // Wait longer after errors to avoid hammering the API
    const delay = errorCount * 2000;
    scheduleTimer = setTimeout(startPassive, delay);
  };

  // ── Ctrl+Space hotkey: force command mode for Sunny ────────────────────────
  console.log('[voice] registering onForceListen');
  window.voice.onForceListen((charName) => {
    console.log('[voice] onForceListen triggered for', charName, 'state=', state);
    if (state === 'passive') {
      clearTimers();
      state = 'switching';
      awaitingChar = charName;
      window.voice.wakeWord(charName);
      try { rec.stop(); } catch { state = 'idle'; setTimeout(() => startCommand(charName), 100); }
    } else if (state === 'idle') {
      awaitingChar = charName;
      window.voice.wakeWord(charName);
      startCommand(charName);
    }
    // If already in command mode, ignore
  });

  // Boot the passive loop
  console.log('[voice] booting passive loop');
  startPassive();
}
