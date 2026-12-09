import * as XLSX from 'xlsx';
import { evaluateChecklist } from '@/lib/checklist';
import {
  extractBracketRemarks,
  formatDateTimeAccra,
  parseFirstNumber,
} from '@/lib/format';
import { STAGE_LABELS, type JobWithRelations, type WindowType } from '@/lib/types';

export interface ParsedWindowDraft {
  position: number;
  location: string;
  type: WindowType;
  width_text: string;
  length_text: string;
  curtain_yards: number | null;
  voile_yards: number | null;
  fabric_code: string;
  remarks: string;
}

export interface ParsedImportResult {
  clientName: string;
  measuredBy: string;
  notes: string;
  sewingMachine: boolean;
  extras: string[];
  windows: ParsedWindowDraft[];
}

interface ColumnMap {
  sr: number;
  width: number;
  length: number;
  location: number;
  type: number;
  curtains: number;
  voile: number;
  fabricCode: number;
  remarks: number | null;
}

const DEFAULT_COLUMNS: ColumnMap = {
  sr: 0,
  width: 1,
  length: 2,
  location: 3,
  type: 4,
  curtains: 5,
  voile: 6,
  fabricCode: 7,
  remarks: null,
};

function cleanCell(val: unknown): string {
  if (val == null) return '';
  return String(val).trim();
}

function isNumericOnly(text: string): boolean {
  if (!text) return false;
  return /^-?\d+(?:\.\d+)?$/.test(text.replace(/,/g, '').trim());
}

function isHeaderRow(cells: string[]): boolean {
  const lower = cells.map((c) => c.toLowerCase());
  const hasWidth = lower.some((c) => c.includes('width'));
  const hasLength = lower.some((c) => c.includes('length'));
  return hasWidth && hasLength;
}

function buildColumnMap(headerCells: string[]): ColumnMap {
  const map: ColumnMap = { ...DEFAULT_COLUMNS };
  headerCells.forEach((raw, idx) => {
    const h = raw.toLowerCase().trim();
    if (!h) return;
    if (h === 'sr' || h.startsWith('sr ') || h.includes('sr no') || h === 'no' || h === 'no.') {
      map.sr = idx;
    } else if (h.includes('width')) {
      map.width = idx;
    } else if (h.includes('length') || h.includes('height') || h.includes('drop')) {
      map.length = idx;
    } else if (h.includes('location') || h.includes('room')) {
      map.location = idx;
    } else if (h === 'type' || h.includes('type')) {
      map.type = idx;
    } else if (h.includes('curtain')) {
      map.curtains = idx;
    } else if (h.includes('voile')) {
      map.voile = idx;
    } else if (h.includes('fabric') || h.includes('code')) {
      map.fabricCode = idx;
    } else if (h.includes('remark')) {
      map.remarks = idx;
    }
  });
  return map;
}

export function clientNameFromFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  return withoutExt
    .replace(/_/g, ' ')
    .replace(/\bclient\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSpreadsheetImport(
  buffer: ArrayBuffer,
  fileName: string
): ParsedImportResult {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      clientName: clientNameFromFileName(fileName),
      measuredBy: '',
      notes: '',
      sewingMachine: false,
      extras: [],
      windows: [],
    };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  let headerRowIndex = -1;
  let colMap: ColumnMap = { ...DEFAULT_COLUMNS };

  for (let i = 0; i < rawRows.length; i++) {
    const cells = (rawRows[i] ?? []).map(cleanCell);
    if (isHeaderRow(cells)) {
      headerRowIndex = i;
      colMap = buildColumnMap(cells);
      break;
    }
  }

  const windows: ParsedWindowDraft[] = [];
  const noteLines: string[] = [];
  const extras: string[] = [];
  let clientName = '';
  let measuredBy = '';
  let sewingMachine = false;

  for (let r = 0; r < rawRows.length; r++) {
    const cells = (rawRows[r] ?? []).map(cleanCell);
    if (cells.every((c) => !c)) continue;

    // Skip primary or repeated header rows
    if (r === headerRowIndex || isHeaderRow(cells)) {
      continue;
    }

    const typeCell = cleanCell(cells[colMap.type]);
    const typeLower = typeCell.toLowerCase();
    const isCurtain = typeLower.includes('curtain');
    const isBlind = typeLower.includes('blind');

    if (isCurtain || isBlind) {
      const windowType: WindowType = isCurtain ? 'curtain' : 'blind';
      const srParsed = parseFirstNumber(cells[colMap.sr]);
      const position = srParsed != null ? Math.round(srParsed) : windows.length + 1;
      const widthText = cleanCell(cells[colMap.width]);
      const lengthText = cleanCell(cells[colMap.length]);
      const location = cleanCell(cells[colMap.location]) || `Window ${position}`;
      const fabricCode = cleanCell(cells[colMap.fabricCode]);
      const explicitRemark =
        colMap.remarks != null ? cleanCell(cells[colMap.remarks]) : '';
      const bracketRemarks = extractBracketRemarks(widthText, lengthText);
      const remarks = [explicitRemark, bracketRemarks]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(' ');

      const curtainYards =
        windowType === 'curtain' ? parseFirstNumber(cells[colMap.curtains]) : null;
      const voileYards =
        windowType === 'curtain' ? parseFirstNumber(cells[colMap.voile]) : null;

      windows.push({
        position,
        location,
        type: windowType,
        width_text: widthText,
        length_text: lengthText,
        curtain_yards: curtainYards,
        voile_yards: voileYards,
        fabric_code: fabricCode,
        remarks,
      });
      continue;
    }

    // Ignore pure TOTAL rows (e.g. "TOTAL" followed only by numbers)
    const nonEmptyCells = cells.filter(Boolean);
    if (
      nonEmptyCells.length > 0 &&
      /^totals?$/i.test(nonEmptyCells[0]) &&
      nonEmptyCells.slice(1).every((c) => isNumericOnly(c))
    ) {
      continue;
    }

    // Collect non-numeric text as site notes
    const textParts = nonEmptyCells.filter((c) => !isNumericOnly(c));
    if (textParts.length === 0) continue;

    const line = textParts.join(' · ').trim();
    if (!line) continue;

    // Extract "taken by X"
    const takenMatch = line.match(/taken\s*by\s*:?\s*([^,;\n]+)/i);
    if (takenMatch && takenMatch[1]) {
      if (!measuredBy) {
        measuredBy = takenMatch[1].trim();
      }
    }

    // Extract "client: X" if explicitly labelled
    const clientMatch = line.match(/^client(?:\s*name)?\s*:\s*(.+)$/i);
    if (clientMatch && clientMatch[1] && !clientName) {
      clientName = clientMatch[1].trim();
      continue;
    }

    if (/machine/i.test(line)) {
      sewingMachine = true;
    }

    if (/scaffold/i.test(line)) {
      if (!extras.includes('Scaffold to site')) {
        extras.push('Scaffold to site');
      }
    }

    // Keep residual text in notes if it isn't solely a taken-by / machine / scaffold directive
    const residual = line
      .replace(/taken\s*by\s*:?\s*[^,;\n]+/gi, '')
      .replace(/\b(?:sewing\s*)?machine(?:\s*to\s*site)?\b/gi, '')
      .replace(/\bscaffold(?:\s*to\s*site)?\b/gi, '')
      .replace(/^[·,;:\s-]+|[·,;:\s-]+$/g, '')
      .trim();

    if (residual) {
      noteLines.push(residual);
    }
  }

  if (!clientName) {
    clientName = clientNameFromFileName(fileName);
  }

  return {
    clientName,
    measuredBy,
    notes: noteLines.join('\n'),
    sewingMachine,
    extras,
    windows,
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
}

export function buildEstimateWorkbook(job: JobWithRelations): XLSX.WorkBook {
  const sortedWindows = [...job.windows].sort((a, b) => a.position - b.position);
  const headers = [
    'Sr No.',
    'Width',
    'Length',
    'Location',
    'Type',
    'CURTAINS',
    'VOILE',
    'Fabric codes',
  ];

  const aoa: (string | number | null | { f: string })[][] = [
    [`${job.client_name} client`],
    [],
    headers,
  ];

  for (const [index, w] of sortedWindows.entries()) {
    aoa.push([
      index + 1,
      w.width_text,
      w.length_text,
      w.location,
      w.type,
      w.type === 'curtain' ? w.curtain_yards : null,
      w.type === 'curtain' ? w.voile_yards : null,
      w.fabric_code ?? '',
    ]);
  }

  const firstDataRow = 4;
  const lastDataRow = sortedWindows.length + 3;
  const totalRow: (string | number | null | { f: string })[] = [
    'TOTAL',
    null,
    null,
    null,
    null,
    sortedWindows.length > 0
      ? { f: `SUM(F${firstDataRow}:F${lastDataRow})` }
      : 0,
    sortedWindows.length > 0
      ? { f: `SUM(G${firstDataRow}:G${lastDataRow})` }
      : 0,
    null,
  ];
  aoa.push(totalRow);

  aoa.push([]);
  const remarksHeadingRow = aoa.length + 1;
  aoa.push(['Remarks']);

  const remarkRows: number[] = [];
  if (job.notes?.trim()) {
    aoa.push([`Project: ${job.notes.trim()}`]);
    remarkRows.push(aoa.length);
  }

  for (const [index, w] of sortedWindows.entries()) {
    const remarks = w.remarks?.trim();
    const dimensions = `${w.width_text} ${w.length_text}`;
    if (remarks && !dimensions.includes(remarks)) {
      aoa.push([`Window ${index + 1} - ${w.location}: ${remarks}`]);
      remarkRows.push(aoa.length);
    }
  }

  aoa.push([]);
  const projectDetailsHeadingRow = aoa.length + 1;
  aoa.push(['Project details']);
  aoa.push(['Phone', job.phone ?? '']);
  aoa.push(['Address', job.address ?? '']);
  aoa.push(['Install date', formatDateTimeAccra(job.install_at)]);
  aoa.push(['Taken by', job.measured_by ?? '']);
  aoa.push(['Machine to site', job.sewing_machine ? 'Yes' : 'No']);
  aoa.push(['Other items', (job.extras ?? []).join(', ')]);

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  worksheet['!cols'] = [
    { wch: 8 },
    { wch: 18 },
    { wch: 22 },
    { wch: 24 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];

  worksheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    { s: { r: remarksHeadingRow - 1, c: 0 }, e: { r: remarksHeadingRow - 1, c: 7 } },
    ...remarkRows.map((row) => ({
      s: { r: row - 1, c: 0 },
      e: { r: row - 1, c: 7 },
    })),
    {
      s: { r: projectDetailsHeadingRow - 1, c: 0 },
      e: { r: projectDetailsHeadingRow - 1, c: 7 },
    },
  ];

  const totalRowNumber = sortedWindows.length + 4;
  for (let row = firstDataRow; row <= totalRowNumber; row += 1) {
    for (const column of ['F', 'G']) {
      const cell = worksheet[`${column}${row}`];
      if (cell) cell.z = '0.##"yards"';
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Estimate');
  return workbook;
}

export function exportEstimateSheet(job: JobWithRelations): void {
  const workbook = buildEstimateWorkbook(job);
  const fileName = sanitizeFileName(`${job.code} ${job.client_name}.xlsx`);
  XLSX.writeFile(workbook, fileName);
}

export function buildManyJobsWorkbook(jobs: JobWithRelations[]): XLSX.WorkBook {
  // 1. Jobs sheet
  const jobsHeaders = [
    'Job code',
    'Client',
    'Stage',
    'Quote',
    'Phone',
    'Address',
    'Install date',
    'Measured by',
    'Curtain windows',
    'Blinds',
    'Total curtain yards',
    'Total voile yards',
    'Sewing machine',
    'Other items',
    'Notes',
    'Packed',
  ];

  const jobsRows: (string | number)[][] = [jobsHeaders];
  const windowsRows: (string | number | null)[][] = [
    [
      'Job code',
      'Client',
      'Address',
      'Install date',
      'Sr',
      'Location',
      'Type',
      'Width (cm)',
      'Length (cm)',
      'Remarks',
      'Curtain yards',
      'Voile yards',
      'Fabric code',
    ],
  ];

  const fabricMap = new Map<
    string,
    {
      fabricCode: string;
      type: WindowType;
      windowCount: number;
      totalCurtainYards: number;
      totalVoileYards: number;
    }
  >();

  for (const job of jobs) {
    const sortedWindows = [...job.windows].sort((a, b) => a.position - b.position);
    const curtains = sortedWindows.filter((w) => w.type === 'curtain');
    const blinds = sortedWindows.filter((w) => w.type === 'blind');

    const totalCurtainYards = curtains.reduce(
      (sum, w) => sum + (Number(w.curtain_yards) || 0),
      0
    );
    const totalVoileYards = curtains.reduce(
      (sum, w) => sum + (Number(w.voile_yards) || 0),
      0
    );

    const summary = evaluateChecklist(job, sortedWindows, job.checklist_ticks ?? []);
    const installDateStr = formatDateTimeAccra(job.install_at);

    jobsRows.push([
      job.code,
      job.client_name,
      STAGE_LABELS[job.stage],
      job.quote_ref ?? '',
      job.phone ?? '',
      job.address ?? '',
      installDateStr,
      job.measured_by ?? '',
      curtains.length,
      blinds.length,
      Number(totalCurtainYards.toFixed(2)),
      Number(totalVoileYards.toFixed(2)),
      job.sewing_machine ? 'Yes' : 'No',
      (job.extras ?? []).join(', '),
      job.notes ?? '',
      `${summary.tickedCount} of ${summary.total}`,
    ]);

    for (const w of sortedWindows) {
      const remarks =
        w.remarks?.trim() || extractBracketRemarks(w.width_text, w.length_text) || '';
      windowsRows.push([
        job.code,
        job.client_name,
        job.address ?? '',
        installDateStr,
        w.position,
        w.location,
        w.type,
        parseFirstNumber(w.width_text),
        parseFirstNumber(w.length_text),
        remarks,
        w.type === 'curtain' ? w.curtain_yards : null,
        w.type === 'curtain' ? w.voile_yards : null,
        w.fabric_code ?? '',
      ]);

      const codeKey = w.fabric_code?.trim() || 'Unspecified';
      const mapKey = `${codeKey}::${w.type}`;
      const existing = fabricMap.get(mapKey) ?? {
        fabricCode: codeKey,
        type: w.type,
        windowCount: 0,
        totalCurtainYards: 0,
        totalVoileYards: 0,
      };
      existing.windowCount += 1;
      existing.totalCurtainYards += Number(w.curtain_yards) || 0;
      existing.totalVoileYards += Number(w.voile_yards) || 0;
      fabricMap.set(mapKey, existing);
    }
  }

  const fabricRows: (string | number)[][] = [
    ['Fabric code', 'Type', 'Number of windows', 'Total curtain yards', 'Total voile yards'],
    ...Array.from(fabricMap.values())
      .sort((a, b) => a.fabricCode.localeCompare(b.fabricCode))
      .map((entry) => [
        entry.fabricCode,
        entry.type,
        entry.windowCount,
        Number(entry.totalCurtainYards.toFixed(2)),
        Number(entry.totalVoileYards.toFixed(2)),
      ]),
  ];

  const workbook = XLSX.utils.book_new();
  const jobsSheet = XLSX.utils.aoa_to_sheet(jobsRows);
  const windowsSheet = XLSX.utils.aoa_to_sheet(windowsRows);
  const fabricSheet = XLSX.utils.aoa_to_sheet(fabricRows);

  XLSX.utils.book_append_sheet(workbook, jobsSheet, 'Jobs');
  XLSX.utils.book_append_sheet(workbook, windowsSheet, 'Windows');
  XLSX.utils.book_append_sheet(workbook, fabricSheet, 'Fabric totals');
  return workbook;
}

export function exportManyJobsExcel(
  jobs: JobWithRelations[],
  filterLabel: string
): void {
  const workbook = buildManyJobsWorkbook(jobs);
  const fileName = sanitizeFileName(`Jobs - ${filterLabel}.xlsx`);
  XLSX.writeFile(workbook, fileName);
}
