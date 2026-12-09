import type { JobWindow, JobWindowInput } from '@/lib/types';

export function isJobWindowInput(value: unknown): value is JobWindowInput {
  if (!value || typeof value !== 'object') return false;
  const window = value as Record<string, unknown>;
  const nullableText = (item: unknown) => item === null || typeof item === 'string';
  const nullableNumber = (item: unknown) =>
    item === null || (typeof item === 'number' && Number.isFinite(item));

  return (
    (window.id === undefined || typeof window.id === 'string') &&
    (window.job_id === undefined || typeof window.job_id === 'string') &&
    typeof window.position === 'number' &&
    Number.isInteger(window.position) &&
    window.position > 0 &&
    typeof window.location === 'string' &&
    (window.type === 'curtain' || window.type === 'blind') &&
    typeof window.width_text === 'string' &&
    typeof window.length_text === 'string' &&
    nullableNumber(window.curtain_yards) &&
    nullableNumber(window.voile_yards) &&
    nullableText(window.fabric_code) &&
    nullableText(window.remarks)
  );
}

export function normalizeJobWindow(
  input: JobWindowInput,
  jobId: string,
  id: string
): JobWindow {
  return {
    id,
    job_id: jobId,
    position: input.position,
    location: input.location,
    type: input.type,
    width_text: input.width_text,
    length_text: input.length_text,
    curtain_yards: input.curtain_yards,
    voile_yards: input.voile_yards,
    fabric_code: input.fabric_code,
    remarks: input.remarks,
  };
}
