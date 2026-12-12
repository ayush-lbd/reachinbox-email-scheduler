export interface ParsedLeadsResult {
  validEmails: string[];
  totalTokensScanned: number;
  duplicateCount: number;
  invalidCount: number;
}

const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const EMAIL_HEADER_NAMES = new Set([
  'email',
  'e-mail',
  'email_address',
  'emailaddress',
  'mail',
  'recipient',
  'lead_email',
]);

export function parseLeadsText(rawText: string): ParsedLeadsResult {
  const seen = new Set<string>();
  const validEmails: string[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;
  let totalTokensScanned = 0;

  const lines = rawText.split(/\r?\n/);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex].trim();
    if (!line) continue;

    // Split CSV/TSV/semicolon/whitespace tokens and strip surrounding quotes
    const tokens = line
      .split(/[,;\t\s]+/)
      .map((t) => t.replace(/^["'<]+|[>"']+$/g, '').trim())
      .filter(Boolean);

    for (const token of tokens) {
      const normalized = token.toLowerCase();

      // Skip common CSV header names on first line
      if (lineIndex === 0 && EMAIL_HEADER_NAMES.has(normalized)) {
        continue;
      }

      if (!normalized.includes('@')) {
        continue;
      }

      totalTokensScanned += 1;

      if (!STRICT_EMAIL_REGEX.test(normalized)) {
        invalidCount += 1;
        continue;
      }

      if (seen.has(normalized)) {
        duplicateCount += 1;
        continue;
      }

      seen.add(normalized);
      validEmails.push(normalized);
    }
  }

  return {
    validEmails,
    totalTokensScanned,
    duplicateCount,
    invalidCount,
  };
}

export async function parseLeadsFile(file: File): Promise<ParsedLeadsResult> {
  const content = await file.text();
  return parseLeadsText(content);
}
