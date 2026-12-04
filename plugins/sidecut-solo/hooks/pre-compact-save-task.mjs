#!/usr/bin/env node
// Saves the session's Solo task state in the checkout's Git folder before a summary, for the
// SessionStart hook to read back. Prints nothing, so it never holds the summary. See
// lib/session-context.mjs.
import { saveTask } from './lib/session-context.mjs';
import { runHook } from './lib/turn-guard.mjs';

await runHook(saveTask);
