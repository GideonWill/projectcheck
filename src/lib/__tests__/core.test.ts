import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { evaluateChecklist, generateChecklistItems } from '@/lib/checklist';
import { canEditJobDetails, canTickChecklist, canViewJob } from '@/lib/permissions';
import {
  buildEstimateWorkbook,
  buildManyJobsWorkbook,
  parseSpreadsheetImport,
} from '@/lib/excel';
import { extractBracketRemarks, parseFirstNumber } from '@/lib/format';
import type { JobWithRelations, JobWindow } from '@/lib/types';

describe('format helpers', () => {
  it('parses first numeric value from dimension strings', () => {
    expect(parseFirstNumber('735cm (automation)')).toBe(735);
    expect(parseFirstNumber('42.5yards')).toBe(42.5);
    expect(parseFirstNumber('-')).toBeNull();
  });

  it('extracts bracket remarks cleanly', () => {
    expect(extractBracketRemarks('370cm', '735cm (automation)')).toBe('(automation)');
    expect(extractBracketRemarks('120cm (glass)', '210cm (automation)')).toBe(
      '(glass) (automation)'
    );
  });
});

describe('job edit permissions', () => {
  it('does not allow estimators to edit installed jobs', () => {
    expect(
      canEditJobDetails('estimator', 'u1', {
        created_by: 'u2',
        stage: 'installed',
      })
    ).toBe(false);
    expect(
      canEditJobDetails('estimator', 'u1', {
        created_by: 'u2',
        stage: 'approved',
      })
    ).toBe(true);
  });

  describe('job preparation permissions', () => {
    it('limits preparation staff to approved jobs and lets them tick checklists', () => {
      expect(canViewJob('preparation', 'approved')).toBe(true);
      expect(canViewJob('preparation', 'measured')).toBe(false);
      expect(canViewJob('preparation', 'installed')).toBe(false);
      expect(canTickChecklist('preparation')).toBe(true);
    });
  });
});

describe('Excel import parser (Section 8 & 13)', () => {
  it('imports sample sheet with windows, extras, sewing flag, and measured_by', () => {
    const aoa = [
      ['Sr No.', 'Width', 'Length', 'Location', 'Type', 'CURTAINS', 'VOILE', 'Fabric codes'],
      [1, '370cm', '735cm (automation)', 'Hall', 'curtain', '42.5yards', '42.5yards', '2100-5'],
      [2, '210cm', '735cm (automation)', 'Hall', 'curtain', '25.5', '25.5', '2100-5'],
      // Repeated header row should be ignored
      ['Sr No.', 'Width', 'Length', 'Location', 'Type', 'CURTAINS', 'VOILE', 'Fabric codes'],
      [7, '270cm', '185cm', 'Kitchen', 'blind', '-', '-', 'GS-26'],
      [8, '90cm', '140cm', 'Visitors washroom', 'blind', '-', '-', 'GS-01'],
      [21, '240cm', '325cm (automation)', 'Upstairs bedroom 2', 'curtain', 12, 12, '1688-11'],
      ['TOTAL', '', '', '', '', 80, 80, ''],
      ['Taken by Habib'],
      ['Machine to site'],
      ['Scaffold to site'],
      ['The client already has automated motors and reels.'],
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseSpreadsheetImport(buf, 'Dr_Frank_client.xlsx');

    expect(parsed.clientName).toBe('Dr Frank');
    expect(parsed.measuredBy).toBe('Habib');
    expect(parsed.sewingMachine).toBe(true);
    expect(parsed.extras).toEqual(['Scaffold to site']);
    expect(parsed.notes).toBe('The client already has automated motors and reels.');
    expect(parsed.windows).toHaveLength(5);

    expect(parsed.windows[0]).toMatchObject({
      position: 1,
      width_text: '370cm',
      length_text: '735cm (automation)',
      location: 'Hall',
      type: 'curtain',
      curtain_yards: 42.5,
      voile_yards: 42.5,
      fabric_code: '2100-5',
      remarks: '(automation)',
    });

    expect(parsed.windows[2]).toMatchObject({
      position: 7,
      type: 'blind',
      curtain_yards: null,
      voile_yards: null,
      fabric_code: 'GS-26',
    });
  });
});

describe('Packing checklist generator (Section 9 & 13)', () => {
  const sampleWindows: JobWindow[] = [
    {
      id: 'w1',
      job_id: 'j1',
      position: 1,
      location: 'Hall',
      type: 'curtain',
      width_text: '370cm',
      length_text: '735cm (automation)',
      curtain_yards: 42.5,
      voile_yards: 42.5,
      fabric_code: '2100-5',
      remarks: '(automation)',
    },
    {
      id: 'w2',
      job_id: 'j1',
      position: 2,
      location: 'Hall',
      type: 'curtain',
      width_text: '210cm',
      length_text: '735cm (automation)',
      curtain_yards: 25.5,
      voile_yards: 25.5,
      fabric_code: '2100-5',
      remarks: '(automation)',
    },
    {
      id: 'w3',
      job_id: 'j1',
      position: 7,
      location: 'Kitchen',
      type: 'blind',
      width_text: '270cm',
      length_text: '185cm',
      curtain_yards: null,
      voile_yards: null,
      fabric_code: 'GS-26',
      remarks: null,
    },
    {
      id: 'w4',
      job_id: 'j1',
      position: 8,
      location: 'Visitors washroom',
      type: 'blind',
      width_text: '90cm',
      length_text: '140cm',
      curtain_yards: null,
      voile_yards: null,
      fabric_code: 'GS-01',
      remarks: null,
    },
    {
      id: 'w5',
      job_id: 'j1',
      position: 21,
      location: 'Upstairs bedroom 2',
      type: 'curtain',
      width_text: '240cm',
      length_text: '325cm (automation)',
      curtain_yards: 12,
      voile_yards: 12,
      fabric_code: '1688-11',
      remarks: '(automation)',
    },
  ];

  const sampleJob: Pick<JobWithRelations, 'sewing_machine' | 'extras'> = {
    sewing_machine: true,
    extras: ['Scaffold to site'],
  };

  it('generates exact items for 3 curtains and 2 blinds', () => {
    const items = generateChecklistItems(sampleJob, sampleWindows);
    const labels = items.map((i) => i.label);

    expect(items.filter((i) => i.category === 'Curtain fabrics')).toHaveLength(3);
    expect(items.filter((i) => i.category === 'Voiles')).toHaveLength(3);
    expect(items.filter((i) => i.category === 'Blinds')).toHaveLength(2);
    expect(labels).toContain('Tie backs × 3');
    expect(labels).toContain('Tie hooks × 3');
    expect(labels).toContain('Ladder');
    expect(labels).toContain('Sewing machine');
    expect(labels).toContain('Scaffold to site');
    // 3 fabrics + 3 voiles + 2 blinds + 2 fittings + 3 equipment = 13
    expect(items).toHaveLength(13);
  });

  it('computes amber and green banners accurately', () => {
    const partial = evaluateChecklist(sampleJob, sampleWindows, [
      { item_key: 'curtain:w1', ticked: true },
    ]);
    expect(partial.isComplete).toBe(false);
    expect(partial.tickedCount).toBe(1);
    expect(partial.bannerText).toContain('12 of 13 items still to pack. Next:');

    const allTicks = partial.items.map((item) => ({
      item_key: item.key,
      ticked: true,
    }));
    const done = evaluateChecklist(sampleJob, sampleWindows, allTicks);
    expect(done.isComplete).toBe(true);
    expect(done.bannerText).toBe('All 13 items verified. Ready to leave.');
    expect(done.cardProgressText).toBe('Ready to leave');
  });
});

describe('Excel exports (Section 11 & 13)', () => {
  it('builds a measurement-style Estimate sheet with remarks below the table', () => {
    const job: JobWithRelations = {
      id: 'j1',
      code: 'CUR-001',
      stage: 'quoted',
      client_name: 'Dr Frank Adjiringanor Demargo',
      phone: '+233200000000',
      address: 'East Legon',
      install_at: '2026-12-15T10:00:00Z',
      measured_by: 'Habib',
      notes: 'Visit 1 tracks, visit 2 curtains',
      sewing_machine: true,
      extras: ['Scaffold to site'],
      quote_ref: 'QT-01',
      created_by: 'u1',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
      windows: [
        {
          id: 'w1',
          job_id: 'j1',
          position: 1,
          location: 'Hall',
          type: 'curtain',
          width_text: '370cm',
          length_text: '735cm (automation)',
          curtain_yards: 42.5,
          voile_yards: 42.5,
          fabric_code: '2100-5',
          remarks: '(automation)',
        },
        {
          id: 'w2',
          job_id: 'j1',
          position: 7,
          location: 'Kitchen',
          type: 'blind',
          width_text: '270cm',
          length_text: '185cm',
          curtain_yards: null,
          voile_yards: null,
          fabric_code: 'GS-26',
          remarks: 'Check corner clearance',
        },
      ],
      checklist_ticks: [],
    };

    const estWb = buildEstimateWorkbook(job);
    expect(estWb.SheetNames).toEqual(['Estimate']);
    const sheet = estWb.Sheets['Estimate'];
    expect(sheet['A1'].v).toBe('Dr Frank Adjiringanor Demargo client');
    expect(sheet['A3'].v).toBe('Sr No.');
    expect(sheet['B3'].v).toBe('Width');
    expect(sheet['H3'].v).toBe('Fabric codes');
    expect(sheet['B4'].v).toBe('370cm');
    expect(sheet['C4'].v).toBe('735cm (automation)');
    expect(sheet['A5'].v).toBe(2);
    expect(sheet['F4'].v).toBe(42.5);
    expect(sheet['F4'].z).toBe('0.##"yards"');
    expect(sheet['H5'].v).toBe('GS-26');
    expect(sheet['A6'].v).toBe('TOTAL');
    expect(sheet['F6'].f).toBe('SUM(F4:F5)');
    expect(sheet['G6'].f).toBe('SUM(G4:G5)');
    expect(sheet['A8'].v).toBe('Remarks');
    expect(sheet['A9'].v).toBe('Project: Visit 1 tracks, visit 2 curtains');
    expect(sheet['A10'].v).toBe('Window 2 - Kitchen: Check corner clearance');
    expect(sheet['A12'].v).toBe('Project details');
    expect(sheet['A13'].v).toBe('Phone');
    expect(sheet['!merges']).toContainEqual({
      s: { r: 0, c: 0 },
      e: { r: 0, c: 7 },
    });

    const manyWb = buildManyJobsWorkbook([job]);
    expect(manyWb.SheetNames).toEqual(['Jobs', 'Windows', 'Fabric totals']);
  });
});
