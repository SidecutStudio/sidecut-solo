import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export function documentPath(root: string, file: string, suffix: string) {
  const base = realpathSync(root);
  if (isAbsolute(file) || !file.endsWith(suffix))
    throw new Error('Expected a project-relative ' + suffix + ' file.');
  const path = realpathSync(resolve(base, file));
  const rel = relative(base, path);
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || !path.endsWith(suffix))
    throw new Error('File outside project or wrong type.');
  const info = statSync(path);
  if (!info.isFile() || info.size > 1024 * 1024)
    throw new Error('Expected a regular file up to 1 MiB.');
  return path;
}

const prose = (text: string) => text.replace(/^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~).*$/gm, '');
const ids = (text: string) => new Set(text.match(/\b[RAD]-\d+(?:\.\d+)*\b/g) ?? []);
export function specCoverage(source: string, steps?: string) {
  const spec = prose(source);
  const plan = steps === undefined ? undefined : ids(prose(steps));
  const decisions = new Set<string>();
  const links = new Map<string, Set<string>>();
  const acceptance = new Map<string, Set<string>>();
  let section = '';
  let current = '';
  let architecture = false;
  for (const line of spec.split(/\r?\n/)) {
    if (/^#{1,4} /.test(line)) {
      current = /^#### (R-\d+(?:\.\d+)*)\b/.exec(line)?.[1] ?? '';
      if (/^## /.test(line)) section = line.slice(3).trim().toLowerCase();
    }
    if (section === 'architecture' && /^[^#<\s]/.test(line)) architecture = true;
    const decision = /^(?:[-*] |\| )(D-\d+)\b.+/.exec(line)?.[1];
    if (section === 'decisions' && decision) decisions.add(decision);
    const refs = ids(line);
    if (current) refs.add(current);
    const choices = [...refs].filter((id) => id.startsWith('D-'));
    for (const ref of refs) {
      if (!ref.startsWith('R-')) continue;
      const set = links.get(ref) ?? new Set<string>();
      for (const choice of choices) set.add(choice);
      links.set(ref, set);
    }
  }
  const examples = Array.from(spec.matchAll(/^\|\s*(A-\d+)\s*\|\s*([^|]+)\|([^\n]*)$/gm)).filter(
    (m) => m[3]?.split('|').filter((c) => c.trim() && !c.trim().startsWith('<')).length === 3,
  );
  for (const row of examples) {
    for (const ref of ids(row[2] ?? '')) {
      const tests = acceptance.get(ref) ?? new Set<string>();
      tests.add(row[1] as string);
      acceptance.set(ref, tests);
    }
  }
  const requirements = Array.from(spec.matchAll(/^#### +(R-\d+(?:\.\d+)*)\b/gm), (m) => {
    const id = m[1] as string;
    const choices = [...(links.get(id) ?? [])];
    const tests = [...(acceptance.get(id) ?? [])];
    return {
      id,
      planned: plan?.has(id) ?? null,
      tests,
      unplannedTests: plan ? tests.filter((t) => !plan.has(t)) : null,
      missingAcceptance: tests.length === 0,
      decisionLinked: choices.length > 0,
      missingDecisions: choices.filter((d) => !decisions.has(d)),
    };
  });
  const known = new Set([
    ...requirements.map((r) => r.id),
    ...examples.map((r) => r[1]),
    ...decisions,
  ]);
  return {
    requirements,
    architecture,
    planChecked: !!plan,
    unknownIds: [...new Set([...ids(spec), ...(plan ?? [])])].filter((id) => !known.has(id)),
    recognized: requirements.length > 0,
    manualMapping: requirements.length
      ? null
      : {
          completion: 'unknown',
          action:
            'List each target from tables and headings. Match it to a passing check on the tested revision. Leave unverified outcomes unknown and confirm delivery separately. Omit percentages.',
          fields: ['target', 'check', 'revision', 'observed outcome', 'delivery status'],
        },
  };
}

type Target = { kind: string; name: string; checks: string[] };
export function verificationCoverage(checks: { id: string; status: string }[], targets: Target[]) {
  const coverage = targets.map((target) => {
    const gaps = target.checks.filter((id) => {
      const matches = checks.filter((c) => c.id === id);
      return matches.length !== 1 || matches[0]?.status !== 'pass';
    });
    return { ...target, gaps, covered: gaps.length === 0 && target.checks.length > 0 };
  });
  return {
    coverage,
    unspecified: ['journey', 'device', 'state', 'backend'].filter(
      (kind) => !targets.some((t) => t.kind === kind),
    ),
  };
}
export function readMarkdown(root: string, file: string) {
  return readFileSync(documentPath(root, file, '.md'), 'utf8');
}
