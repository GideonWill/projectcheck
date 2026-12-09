export async function extractPdfRowsText(buffer: ArrayBuffer): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const allLines: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    type PositionedItem = { x: number; y: number; text: string };
    const items: PositionedItem[] = [];

    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        const transform = item.transform as number[];
        const x = transform[4] ?? 0;
        const y = transform[5] ?? 0;
        items.push({ x, y, text: item.str.trim() });
      }
    }

    // Group items by vertical position (within ~4pt tolerance)
    items.sort((a, b) => b.y - a.y || a.x - b.x);

    const rows: PositionedItem[][] = [];
    for (const item of items) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow[0].y - item.y) <= 4) {
        lastRow.push(item);
      } else {
        rows.push([item]);
      }
    }

    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      const line = row.map((i) => i.text).join(' | ');
      if (line.trim()) {
        allLines.push(line);
      }
    }
  }

  return allLines.join('\n').trim();
}
