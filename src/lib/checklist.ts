import type { ChecklistTick, Job, JobWindow } from '@/lib/types';

export type ChecklistCategory =
  | 'Curtain fabrics'
  | 'Voiles'
  | 'Blinds'
  | 'Fittings'
  | 'Equipment';

export interface ChecklistItem {
  key: string;
  category: ChecklistCategory;
  label: string;
  sublabel?: string;
}

export interface ChecklistSummary {
  items: ChecklistItem[];
  total: number;
  tickedCount: number;
  remainingCount: number;
  isComplete: boolean;
  firstMissing: ChecklistItem | null;
  bannerText: string;
  cardProgressText: string;
}

function normalizeExtraKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function generateChecklistItems(
  job: Pick<Job, 'sewing_machine' | 'extras'>,
  windows: JobWindow[]
): ChecklistItem[] {
  const sorted = [...windows].sort((a, b) => a.position - b.position);
  const curtains = sorted.filter((w) => w.type === 'curtain');
  const blinds = sorted.filter((w) => w.type === 'blind');

  const items: ChecklistItem[] = [];

  // 1. Curtain fabrics
  for (const w of curtains) {
    const codePart = w.fabric_code?.trim() ? w.fabric_code.trim() : 'Unspecified';
    const yardsPart = w.curtain_yards != null ? ` · ${w.curtain_yards} yd` : '';
    items.push({
      key: `curtain:${w.id}`,
      category: 'Curtain fabrics',
      label: `Fabric ${codePart}${yardsPart}`,
      sublabel: `#${w.position} ${w.location} · ${w.width_text} × ${w.length_text}`,
    });
  }

  // 2. Voiles
  for (const w of curtains) {
    if (w.voile_yards != null && Number(w.voile_yards) > 0) {
      items.push({
        key: `voile:${w.id}`,
        category: 'Voiles',
        label: `Voile · ${w.voile_yards} yd`,
        sublabel: `#${w.position} ${w.location} · ${w.width_text} × ${w.length_text}`,
      });
    }
  }

  // 3. Blinds
  for (const w of blinds) {
    const codePart = w.fabric_code?.trim() ? w.fabric_code.trim() : 'Unspecified';
    items.push({
      key: `blind:${w.id}`,
      category: 'Blinds',
      label: `Blind ${codePart}`,
      sublabel: `#${w.position} ${w.location} · ${w.width_text} × ${w.length_text}`,
    });
  }

  // 4. Fittings (curtain windows only)
  if (curtains.length > 0) {
    items.push({
      key: 'fitting:tie_backs',
      category: 'Fittings',
      label: `Tie backs × ${curtains.length}`,
    });
    items.push({
      key: 'fitting:tie_hooks',
      category: 'Fittings',
      label: `Tie hooks × ${curtains.length}`,
    });
  }

  // 5. Equipment
  items.push({
    key: 'equip:ladder',
    category: 'Equipment',
    label: 'Ladder',
  });

  if (job.sewing_machine) {
    items.push({
      key: 'equip:sewing_machine',
      category: 'Equipment',
      label: 'Sewing machine',
    });
  }

  const seenExtras = new Map<string, number>();
  for (const rawExtra of job.extras ?? []) {
    const extra = rawExtra.trim();
    if (!extra) continue;
    const base = normalizeExtraKey(extra) || 'item';
    const count = (seenExtras.get(base) ?? 0) + 1;
    seenExtras.set(base, count);
    const key = count === 1 ? `extra:${base}` : `extra:${base}_${count}`;
    items.push({
      key,
      category: 'Equipment',
      label: extra,
    });
  }

  return items;
}

export function evaluateChecklist(
  job: Pick<Job, 'sewing_machine' | 'extras'>,
  windows: JobWindow[],
  ticks: Pick<ChecklistTick, 'item_key' | 'ticked'>[]
): ChecklistSummary {
  const items = generateChecklistItems(job, windows);
  const tickMap = new Map<string, boolean>();
  for (const t of ticks) {
    tickMap.set(t.item_key, t.ticked);
  }

  let tickedCount = 0;
  let firstMissing: ChecklistItem | null = null;

  for (const item of items) {
    if (tickMap.get(item.key) === true) {
      tickedCount += 1;
    } else if (!firstMissing) {
      firstMissing = item;
    }
  }

  const total = items.length;
  const remainingCount = total - tickedCount;
  const isComplete = total > 0 && remainingCount === 0;

  const bannerText = isComplete
    ? `All ${total} items verified. Ready to leave.`
    : `${remainingCount} of ${total} items still to pack. Next: ${firstMissing?.label ?? ''}`;

  const cardProgressText = isComplete
    ? 'Ready to leave'
    : `${tickedCount} of ${total} packed`;

  return {
    items,
    total,
    tickedCount,
    remainingCount,
    isComplete,
    firstMissing,
    bannerText,
    cardProgressText,
  };
}
