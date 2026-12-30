import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { POSITION_OPTION, REQUEST_RELATIONS, positionPhrase, positionShort } from '@/lib/relation-label';
import { weightedScore360 } from '@/lib/score360';
import { MyRequests } from '@/app/(app)/penilaian/my-requests';

/** Bug Q3 2026: pilihan "Atasan saya" disimpan sebagai 'Atasan' = penilai adalah atasan (arah terbalik). */
describe('arah garis hubungan = posisi penilai terhadap yang dinilai', () => {
  it('pilihan form dibaca dari sudut penilai', () => {
    expect(POSITION_OPTION.Atasan).toBe('Saya atasannya');
    expect(POSITION_OPTION.Bawahan).toBe('Saya bawahannya');
    expect(POSITION_OPTION.Peer).toBe('Rekan sejawat (Peer)'); // sesuai video panduan
    expect(POSITION_OPTION.Cross).toBe('Lintas Divisi (Cross)');
    expect([...REQUEST_RELATIONS].sort()).toEqual(['Atasan', 'Bawahan', 'Cross', 'Peer']);
  });

  it("nilai 'Atasan' memang masuk bobot Atasan di rumus, 'Bawahan' masuk Internal", () => {
    const w = { atasan: 40, internal: 60 };
    const g = { atasan: [100], peer: [], cross: [], bawahan: [50, 50], self: [] };
    expect(weightedScore360(g, '2class_auto', w)).toBe(70); // 100×40% + 50×60%
  });

  it('daftar dan kalimat memakai arah yang sama', () => {
    expect(positionShort('Bawahan')).toBe('Saya bawahannya');
    expect(positionPhrase('Bawahan')).toBe('bawahannya');
    expect(positionShort(null)).toBe('—');
  });

  it('Permohonan Saya menulis posisi penilai', () => {
    const html = renderToStaticMarkup(createElement(MyRequests, { requests: [{
      id: '1', kind: 'add', targetName: 'Budi', oldRelation: null, newRelation: 'Bawahan', reason: 'x', rejectReason: null, status: 'pending',
    }] }));
    expect(html).toContain('Menilai Budi sebagai bawahannya');
  });

  it('form Ajukan Penilaian & Minta Koreksi memakai pilihan yang sama, tanpa pilihan awal', () => {
    for (const f of ['request-assessment-form.tsx', 'correction-button.tsx']) {
      const src = readFileSync(join('app/(app)/penilaian', f), 'utf8');
      expect(src).toContain('POSITION_OPTION[r]}</option>');
      expect(src).toContain('<option value="">');
      expect(src).not.toMatch(/(atasan|bawahan) saya/i);
    }
  });

  it('label terbalik tidak dipakai lagi di layar', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
    const bad = [...walk('app'), ...walk('components')].filter((f) => /['">](Atasan|Bawahan) saya['"<]/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
