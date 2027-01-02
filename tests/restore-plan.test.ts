import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { checkBackup, describeTarget, fixDate, orderTables, splitColumns, tablesToRestore } from '../scripts/lib/restore-plan.mjs';

// Restore dulu memakai daftar 20 tabel tetap: tabel lain hilang diam-diam dan skrip tetap menulis "Restore selesai".
const migrations = readdirSync('supabase/migrations').map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
const tablesInMigrations = [...new Set([...migrations.matchAll(/^create table (?:if not exists )?(?:public\.)?([a-z0-9_]+)/gim)].map((m) => m[1]))];
const manifestOf = (tables: string[]) => ({ tables: Object.fromEntries(['auth.users', 'auth.identities', ...tables].map((t) => [t, 1])) });
const backup = (manifest: { tables: Record<string, number> }, change: Record<string, string | null> = {}) => {
  const files: Record<string, string | null> = { ...Object.fromEntries(Object.keys(manifest.tables).map((t) => [t, '[{"id":1}]'])), ...change };
  return { manifest, files: [...Object.keys(files).filter((t) => files[t] != null).map((t) => `${t}.json`), '_manifest.json'], read: (t: string) => files[t] ?? null };
};

describe('tabel yang dipulihkan', () => {
  it('SEMUA tabel dari migrasi + tabel yang belum pernah ada ikut dipulihkan', () => {
    expect(tablesInMigrations.length).toBeGreaterThan(30);
    const all = [...tablesInMigrations, 'tabel_masa_depan'];
    const m = manifestOf(all);
    expect(tablesToRestore(m).sort()).toEqual(['auth.users', 'auth.identities', ...all].sort());
    const { errors, data } = checkBackup(backup(m));
    expect(errors).toEqual([]);
    expect(data.has('tabel_masa_depan')).toBe(true);
  });

  it('skrip tidak memuat daftar tabel tertulis tangan', () => {
    const src = readFileSync('scripts/restore.mjs', 'utf8') + readFileSync('scripts/lib/restore-plan.mjs', 'utf8');
    expect(tablesInMigrations.filter((t) => new RegExp(`'(public\\.)?${t}'`).test(src))).toEqual([]);
  });

  it('--no-auth hanya melewati akun login', () => {
    expect(tablesToRestore(manifestOf(['employees']), { skipAuth: true })).toEqual(['employees']);
  });
});

describe('pemeriksaan folder backup', () => {
  const m = manifestOf(['employees', 'periods']);
  it.each([
    ['berkas hilang', { employees: null }, /employees\.json hilang/],
    ['jumlah baris beda', { employees: '[]' }, /berisi 0 baris, manifest mencatat 1/],
    ['berkas terpotong', { employees: '[{"id":' }, /rusak/],
    ['berkas di luar manifest', { asing: '[]' }, /tidak tercatat/],
  ])('%s → ditolak', (_n, change, msg) => {
    expect(checkBackup(backup(m, change)).errors.join('\n')).toMatch(msg);
  });

  it('akun login tak ada di manifest → ditolak, kecuali --no-auth', () => {
    const noAuth = { tables: { employees: 1 } };
    expect(checkBackup(backup(noAuth)).errors).toHaveLength(2);
    expect(checkBackup({ ...backup(noAuth), skipAuth: true }).errors).toEqual([]);
  });
});

describe('urutan & kolom', () => {
  it('induk selalu sebelum anak; relasi ke diri sendiri bukan masalah', () => {
    const { order, cyclic } = orderTables(['a_anak', 'b_induk', 'auth.users'], [
      { child: 'a_anak', parent: 'b_induk' }, { child: 'b_induk', parent: 'auth.users' }, { child: 'b_induk', parent: 'b_induk' }]);
    expect(order).toEqual(['auth.users', 'b_induk', 'a_anak']);
    expect(cyclic).toEqual([]);
  });

  it('tabel yang saling merujuk dilaporkan dan tetap ada di urutan', () => {
    const r = orderTables(['x', 'y', 'z'], [{ child: 'x', parent: 'y' }, { child: 'y', parent: 'x' }]);
    expect(r.cyclic).toEqual(['x', 'y']);
    expect(r.order.sort()).toEqual(['x', 'y', 'z']);
  });

  it('kolom berisi yang tak ada di tujuan dilaporkan; kolom terhitung tidak ditulis', () => {
    const r = splitColumns([{ id: 1, hilang: null }, { id: 2, hilang: 'x', hitung: 3 }], [{ name: 'id', generated: false }, { name: 'hitung', generated: true }]);
    expect(r).toEqual({ use: ['id'], lost: ['hilang'] });
  });
});

describe('fixDate — backup lama dari laptop WIB', () => {
  it.each([
    ['2026-06-30T17:00:00.000Z', '2026-07-01'], // tengah malam WIB
    ['2026-07-01T00:00:00.000Z', '2026-07-01'], // GitHub Actions (UTC)
    ['2026-07-01', '2026-07-01'],
  ])('%s → %s', (a, b) => expect(fixDate(a)).toBe(b));
  it('null tetap null', () => expect(fixDate(null)).toBeNull());
});

describe('describeTarget', () => {
  it('mengenali production lewat alamat langsung maupun pooler, tanpa membawa sandi', () => {
    for (const url of ['postgresql://postgres:rahasia@db.beajoczjpywozavatzmf.supabase.co:5432/postgres',
      'postgresql://postgres.beajoczjpywozavatzmf:rahasia@aws-0-x.pooler.supabase.com:5432/postgres']) {
      const t = describeTarget(url);
      expect(t.production).toBe(true);
      expect(JSON.stringify(t)).not.toContain('rahasia');
    }
    expect(describeTarget('postgres://u:p@127.0.0.1:5432/uji').production).toBe(false);
  });
});
