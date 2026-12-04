#!/usr/bin/env node
import { sessionContext } from './lib/session-context.mjs';
// Adds one line about this checkout's Solo settings and unfinished task when there's something to
// act on, and after a summary the task state saved before it. See lib/session-context.mjs.
import { runHook } from './lib/turn-guard.mjs';

await runHook(sessionContext);
