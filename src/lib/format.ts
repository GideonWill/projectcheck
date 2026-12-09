export const TIMEZONE = 'Africa/Accra';
export const CURRENCY = 'GHS';

export function formatDateTimeAccra(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Invalid date';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatDateAccra(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Invalid date';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Converts an ISO timestamp to an HTML <input type="datetime-local"> string in Africa/Accra.
 */
export function toDateTimeLocalAccra(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/**
 * Converts a datetime-local string (interpreted in Africa/Accra, UTC+00:00) to ISO.
 */
export function fromDateTimeLocalAccra(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  // Africa/Accra is UTC+0 all year round (no DST)
  const date = new Date(`${trimmed}:00Z`);
  if (Number.isNaN(date.getTime())) {
    const fallback = new Date(trimmed);
    return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
  }
  return date.toISOString();
}

/**
 * Parses the first numeric value found in a measurement text (e.g. "735cm (automation)" -> 735).
 */
export function parseFirstNumber(text: string | number | null | undefined): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (!text) return null;
  const match = String(text).match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Extracts parenthetical remarks such as "(automation)" or "(glass)" from dimension strings.
 */
export function extractBracketRemarks(...texts: Array<string | null | undefined>): string {
  const found: string[] = [];
  for (const text of texts) {
    if (!text) continue;
    const matches = String(text).match(/\([^)]+\)/g);
    if (matches) {
      for (const m of matches) {
        const clean = m.trim();
        if (clean && !found.includes(clean)) {
          found.push(clean);
        }
      }
    }
  }
  return found.join(' ');
}
