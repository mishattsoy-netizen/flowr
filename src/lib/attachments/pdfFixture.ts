/** Build a tiny valid multi-page text PDF for tests (no fixture files needed). */
export function buildTinyPdf(pageCount: number): Buffer {
  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1 = catalog, 2 = pages tree
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(''); // placeholder for pages tree
  for (let i = 0; i < pageCount; i++) {
    const pageId = objects.length + 1;
    pageIds.push(pageId);
    const contentId = pageId + 1;
    const stream = `BT /F1 14 Tf 20 100 Td (Page ${i + 1}) Tj ET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 ${2 + pageCount * 2 + 1} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
