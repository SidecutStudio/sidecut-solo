import { inventory, WorkflowError } from '../git/git.ts';
import { placeholder } from './reviews.ts';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function named(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function source(value: unknown) {
  if (!named(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ['https:', 'http:', 'file:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    url.pathname.length > 1
  );
}
function explanation(value: unknown) {
  return named(value) && !placeholder(value);
}

/** Inspect a builder's declared results without saving a review or consuming a round. */
export function reviewReady(repo: string, input: unknown) {
  const { head, status } = inventory(repo);
  if (!record(input) || input.head !== head || head === '(unborn)')
    throw new WorkflowError('Use the full tested head. Rerun affected checks if it moved.');
  if (status.length) throw new WorkflowError('Review needs a clean checkout of the tested commit.');
  const { checks, risks, research } = input;
  if (!Array.isArray(risks) || !risks.every(named))
    throw new WorkflowError('List operation risks, or use [] for routine local work.');
  if (risks.length) {
    if (
      !record(research) ||
      !Array.isArray(research.sources) ||
      !research.sources.length ||
      !research.sources.every(source) ||
      !explanation(research.comparison) ||
      !explanation(research.decision)
    )
      throw new WorkflowError(
        'Use solo-research for missing versioned sources, implementation comparison and decision.',
      );
  }
  if (!record(checks) || !Object.keys(checks).length || !Object.keys(checks).every(named))
    throw new WorkflowError('Supply named targeted checks.');
  const pending = [...new Set([...risks, ...Object.keys(checks)])].filter(
    (name) => !Object.hasOwn(checks, name) || checks[name] !== 'pass',
  );
  if (pending.length)
    throw new WorkflowError('Resolve and rerun before review: ' + pending.join(', '));
  return { ready: true, head, checks: Object.keys(checks), risks };
}
