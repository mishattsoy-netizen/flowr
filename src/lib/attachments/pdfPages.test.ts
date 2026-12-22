import { describe, expect, it } from 'vitest';
import { renderPdfPageImages } from './pdfPages';
import { buildTinyPdf } from './pdfFixture';

describe('PDF page rendering', () => {
  it('renders PDF pages to JPEG page images', async () => {
    const buf = buildTinyPdf(2);
    const res = await renderPdfPageImages(buf, { maxPages: 2 });
    expect(res.totalPages).toBe(2);
    expect(res.images).toHaveLength(2);
    expect(res.images[0].page).toBe(1);
    expect(res.images[0].mime).toBe('image/jpeg');
    expect(res.images[0].data[0]).toBe(0xff);
    expect(res.images[0].data[1]).toBe(0xd8);
    expect(res.images[0].width).toBeGreaterThan(100);
    expect(res.notice).toBeUndefined();
  });

  it('caps rendered pages and reports a notice when pages are omitted', async () => {
    const res = await renderPdfPageImages(buildTinyPdf(3), { maxPages: 1 });
    expect(res.totalPages).toBe(3);
    expect(res.images).toHaveLength(1);
    expect(res.notice).toContain('first 1 of 3');
  });

  it('returns a clear notice for unreadable PDF bytes', async () => {
    const res = await renderPdfPageImages(Buffer.from('not a pdf'), { maxPages: 2 });
    expect(res.images).toEqual([]);
    expect(res.notice).toBeTruthy();
  });
});
