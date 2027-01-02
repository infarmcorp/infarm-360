import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeClient, type QResult } from './helpers/mock-supabase';

// Administrator Sistem (0078): menu HRD dengan identitas sendiri, Review lihat saja, tak tampil di daftar pegawai.
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => jar }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(), logAuditAsService: vi.fn() }));

import { createAdminClient, createClient } from '@/lib/supabase/server';
import { APP_ADMIN_LOG_NAMES, APP_ADMIN_NAME, canSection, HRD_SECTIONS, isAppAdmin, isFullHrd, reportDetailRoute, withoutAppAdmin } from '@/lib/auth/roles';
import { emailForLoginId, loadLoginRoster } from '@/lib/auth/login-roster';
import { resetPassword, setHrdSections } from '@/app/(app)/admin/pegawai/actions';
import { bulkFinalizeAccepted, saveOrFinalizeReport } from '@/app/(app)/admin/laporan/actions';
import { GET as modeAdmin } from '@/app/auth/mode-admin/route';

const APP = { role: 'employee', is_hrd_admin: true, hrd_sections: ['aplikasi'] };
const HRD = { role: 'hrd', is_hrd_admin: true, hrd_sections: null };
const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const as = (tables: Record<string, QResult[]>) => {
  const c = makeClient({ user: { id: 'u1' }, tables });
  vi.mocked(createClient).mockResolvedValue(c as never);
  return c;
};
const updateUserById = vi.fn(async () => ({ error: null }));
beforeEach(() => {
  vi.clearAllMocks();
  jar.get.mockReturnValue({ value: 'admin' });
  vi.mocked(createAdminClient).mockReturnValue({ auth: { admin: { updateUserById } } } as never);
});

describe('izin', () => {
  it('semua bagian HRD kecuali menulis Laporan; HRD penuh bukan Administrator Sistem', () => {
    expect(HRD_SECTIONS.filter((s) => !canSection(APP, s))).toEqual(['laporan']);
    expect([isAppAdmin(APP), isFullHrd(APP), isAppAdmin(HRD)]).toEqual([true, true, false]);
    expect(isAppAdmin({ ...APP, is_hrd_admin: false })).toBe(false);
  });
  it('detail laporan lewat jalur grant (lihat saja, tanpa nama penilai)', () => {
    expect(reportDetailRoute(APP, 'admin', true)).toBe('grant');
  });
  it('merilis, memfinalisasi, dan finalisasi massal ditolak', async () => {
    as({ employees: [{ data: APP }], page_grants: [{ data: [{ section: 'review', scopes: ['all'], can_edit: false, can_finalize: false }] }] });
    expect(await saveOrFinalizeReport(ID, true)).toMatchObject({ ok: false, error: expect.stringContaining('hanya-lihat') });
    as({ employees: [{ data: APP }] });
    expect((await bulkFinalizeAccepted()).ok).toBe(false);
  });
  it('HRD tidak bisa memberi tanda Administrator Sistem', async () => {
    const c = as({ employees: [{ data: HRD }] });
    expect((await setHrdSections(ID, ['aplikasi'])).ok).toBe(false);
    expect(c.calls).toEqual([]);
  });
});

describe('nama di log', () => {
  it('filter mengenali nama sekarang, nama lama, dan perubahan lewat SQL', () => {
    const hit = (n: string) => APP_ADMIN_LOG_NAMES.some((p) => n.toLowerCase().startsWith(p.toLowerCase()));
    for (const n of [APP_ADMIN_NAME, 'Admin Aplikasi', 'Admin aplikasi (SQL)']) expect(hit(n), n).toBe(true);
    expect(hit('Budi')).toBe(false);
  });
});

describe('login hanya lewat Google', () => {
  it('tidak ada di dropdown, dan id-nya ditolak di login sandi', async () => {
    const rows = [{ id: ID, name: 'Administrator Sistem', role: 'employee', dept: 'HRD-GA', hrd_sections: ['aplikasi'] }, { id: ID2, name: 'Budi', role: 'hrd', dept: 'HRD-GA', hrd_sections: null }];
    const getUserById = vi.fn();
    vi.mocked(createAdminClient).mockReturnValue({
      ...makeClient({ tables: { employees: [{ data: rows }, { data: rows[0] }] } }),
      auth: { admin: { listUsers: async () => ({ data: { users: rows.map((r) => ({ id: r.id, email: 'x@x.id' })) }, error: null }), getUserById } },
    } as never);
    expect(await loadLoginRoster()).toEqual({ users: [{ id: ID2, name: 'Budi', role: 'hrd', dept: 'HRD-GA' }], failed: false });
    expect(await emailForLoginId(ID)).toBeNull();
    expect(getUserById).not.toHaveBeenCalled();
  });
  it('HRD tidak bisa menyetel sandinya; gagal membaca = ditolak', async () => {
    as({ employees: [{ data: HRD }, { data: { name: 'Administrator Sistem', ...APP } }] });
    expect((await resetPassword(ID, 'sandi-baru')).ok).toBe(false);
    as({ employees: [{ data: HRD }, { error: { message: 'x' } }] });
    expect((await resetPassword(ID, 'sandi-baru')).ok).toBe(false);
    expect(updateUserById).not.toHaveBeenCalled();
  });
  it('Mode Admin hanya dipasang untuk Administrator Sistem', async () => {
    as({ employees: [{ data: HRD }] });
    await modeAdmin(new Request('https://x.id/auth/mode-admin'));
    expect(jar.set).not.toHaveBeenCalled();
    as({ employees: [{ data: APP }] });
    const res = await modeAdmin(new Request('https://x.id/auth/mode-admin'));
    expect(jar.set).toHaveBeenCalledWith('hrd_mode', 'admin', expect.anything());
    expect(res.headers.get('location')).toBe('https://x.id/');
  });
});

describe('tidak tampil di daftar pegawai', () => {
  it('withoutAppAdmin', () => {
    expect(withoutAppAdmin([{ id: 1, hrd_sections: ['aplikasi'] }, { id: 2, hrd_sections: ['laporan'] }, { id: 3, hrd_sections: null }]).map((r) => r.id)).toEqual([2, 3]);
    expect(withoutAppAdmin(null)).toEqual([]);
  });
  /**
   * Tiap pembacaan DAFTAR pegawai wajib membuang eksternal (`is_external`) atau memakai `withoutAppAdmin`. Yang di bawah sudah
   * diperiksa: hanya peta id → nama, hitungan per id, atau daftar yang disaring sesudahnya. Pembacaan baru yang gagal di sini:
   * saring dulu; tambah angka hanya bila namanya tak pernah ditampilkan sebagai pilihan atau baris.
   */
  const REVIEWED: Record<string, number> = {
    'app/(app)/admin/ekspor/actions.ts': 12,
    'app/(app)/admin/pegawai/actions.ts': 1,
    'app/(app)/admin/progress/actions.ts': 1,
    'app/(app)/admin/progress/page.tsx': 1,
    'lib/task-manager.ts': 1,
    'lib/violation-access.ts': 1,
    'lib/mcp/team-data.ts': 1,
  };
  it('pembacaan daftar pegawai baru wajib menyaringnya', () => {
    const files = ['app', 'lib'].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(d, f).replaceAll('\\', '/')));
    const found: Record<string, number> = {};
    for (const f of files) {
      for (const part of readFileSync(f, 'utf8').split(/from\('employees'\)/).slice(1)) {
        const q = part.slice(0, 400).split(/;|from\('/)[0];
        if (!/is_external|hrd_sections|\.(eq|in)\('id'|\.(insert|update|upsert|delete)\(|'is_coordinator', true/.test(q)) found[f] = (found[f] ?? 0) + 1;
      }
    }
    expect(found).toEqual(REVIEWED);
  });
});
