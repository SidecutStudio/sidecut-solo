/** Shared export redaction; never retain credentialed URL components. */
export function redactExportUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    const sensitive =
      /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|CANARY[_:-][A-Z0-9_-]{3,}|\b(?:sk|pk|api)[-_][A-Z0-9_-]{12,}|bearer\s+\S+)/i;
    const decoded = (value: string) => {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    };
    if (sensitive.test(decoded(url.pathname))) url.pathname = '/[REDACTED_PATH]';
    if (sensitive.test(decoded(url.hash)) || /(token|secret|password|auth|session)/i.test(url.hash))
      url.hash = '[REDACTED]';
    for (const [key, value] of url.searchParams) {
      if (
        /(token|secret|password|auth|session|key|credential|code|signature)/i.test(key) ||
        sensitive.test(value)
      )
        url.searchParams.set(key, '[REDACTED]');
    }
    return url.toString();
  } catch {
    return '[INVALID_URL]';
  }
}

/** Secret-looking text patterns removed from every exported text value. */
const SECRET_TEXT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]'],
  [/\b(?:bearer\s+)[A-Z0-9._~+/-]+=*/gi, '[REDACTED_TOKEN]'],
  [/\b(?:sk|pk|api)[-_][A-Z0-9_-]{12,}\b/gi, '[REDACTED_TOKEN]'],
  [/\bCANARY[_:-][A-Z0-9_-]{3,}\b/gi, '[REDACTED_CANARY]'],
];

/** Applies the secret patterns without changing whitespace. */
export function redactSecretText(value: string): string {
  return SECRET_TEXT_PATTERNS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    value,
  );
}
