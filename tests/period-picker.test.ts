import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { PeriodPicker } from '@/app/(app)/pengembangan/period-picker';

const periods = ['Q4 2026', 'Q3 2026', 'Q2 2026', 'Q1 2026', 'Q4 2025', 'Q3 2025'].map((label) => ({ id: label, label }));
const html = (openCounts?: Map<string, number>) =>
  renderToStaticMarkup(createElement(PeriodPicker, { periods, selected: 'Q4 2026', base: '/x', openCounts }));

describe('PeriodPicker', () => {
  it('4 tombol terbaru, sisanya di daftar', () => {
    const out = html();
    expect(out.match(/<a /g)).toHaveLength(4);
    expect(out).toContain('Periode lain…');
    expect(out).not.toContain('belum selesai');
  });
  it('jumlah belum selesai tampil di tombol, di pilihan daftar, dan di judul daftar', () => {
    const out = html(new Map([['Q3 2026', 8], ['Q4 2025', 3], ['Q3 2025', 1]]));
    expect(out).toContain('Q3 2026 · 8 belum selesai');
    expect(out).toContain('Q4 2025 · 3 belum selesai');
    expect(out).toContain('Periode lain · 4 belum selesai');
  });
});
