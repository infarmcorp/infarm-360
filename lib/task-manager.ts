import type { createAdminClient } from '@/lib/supabase/server';
import { ajuanPenaltyApplies } from '@/lib/late';
import { fetchAllPaged } from '@/lib/supabase/paginate';

/**
 * Kirim jumlah penilaian 360° tiap penilai ke Infarm Task Manager (keputusan pemilik 2026-12-24; TEKNIS.md §3.7).
 *
 * YANG BOLEH KELUAR hanya kolom `TaskItem` + periode, deadline, dan alamat halaman Penilaian. JANGAN tambah nama yang dinilai,
 * sisa penilaian, skor, komentar, atau Laporan Pelanggaran. Penerima menolak kiriman berkolom lain.
 *
 * Kiriman = keadaan lengkap: penilai yang tidak ada di daftar dihapus di sana. Karena itu GAGAL MEMBACA = MELEMPAR, tidak
 * pernah mengirim daftar kosong atau sebagian. Hanya membaca database (service_role); pemanggil wajib sudah memeriksa haknya.
 */
type Admin = ReturnType<typeof createAdminClient>;

export type TaskItem = { email: string; total: number; done: boolean };
export type TaskSnapshot = { period: string | null; deadline: string | null; items: TaskItem[] };

const EMPTY: TaskSnapshot = { period: null, deadline: null, items: [] };
const key = (assessor: string, target: string) => `${assessor}|${target}`;

/** Email login per id (disimpan di Supabase Auth, bukan di tabel pegawai). Gagal di halaman mana pun = melempar. */
async function loadEmails(db: Admin): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error('Gagal membaca email');
    for (const u of data.users) if (u.email) out.set(u.id, u.email.trim().toLowerCase());
    if (data.users.length < 200) return out;
  }
}

/** 'YYYY-MM-DD' menurut WIB. */
const wibDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);

type ActivePeriod = { id: string; label: string; start_date: string; assessment_deadline: string | null };

/** Periode aktif yang form 360°-nya sedang dibuka; selain itu null. */
async function openPeriod(db: Admin): Promise<ActivePeriod | null> {
  const { data: p, error } = await db.from('periods')
    .select('id, label, start_date, has_360, form_open, assessment_deadline').eq('status', 'active').limit(1).maybeSingle();
  if (error) throw new Error('Gagal membaca periode');
  return p?.has_360 && p.form_open ? p : null;
}

/**
 * Jumlah penilaian per penilai (`assessorId` = satu orang saja). Yang dihitung = kewajiban yang juga dihitung potongan
 * keterlambatan: Wajib + ajuan yang disetujui HRD, tanpa Ad-Hoc dan tanpa penilaian yang dibatalkan HRD.
 */
async function countDuties(db: Admin, p: ActivePeriod, assessorId?: string): Promise<Map<string, { total: number; sent: number }>> {
  const [maps, asmts, ajuan] = await Promise.all([
    fetchAllPaged<{ assessor_id: string; target_id: string; mandatory: boolean }>((from, to) => {
      const q = db.from('mappings').select('assessor_id, target_id, mandatory')
        .eq('period_id', p.id).eq('is_active', true).eq('is_adhoc', false);
      return (assessorId ? q.eq('assessor_id', assessorId) : q).order('id').range(from, to);
    }),
    fetchAllPaged<{ assessor_id: string; target_id: string; status: string }>((from, to) => {
      const q = db.from('assessments').select('assessor_id, target_id, status').eq('period_id', p.id);
      return (assessorId ? q.eq('assessor_id', assessorId) : q).order('id').range(from, to);
    }),
    ajuanPenaltyApplies(p.start_date)
      ? fetchAllPaged<{ assessor_id: string; target_id: string }>((from, to) => {
        const q = db.from('relation_correction_requests').select('assessor_id, target_id')
          .eq('period_id', p.id).eq('kind', 'add').eq('status', 'approved');
        return (assessorId ? q.eq('assessor_id', assessorId) : q).order('id').range(from, to);
      })
      : Promise.resolve([]),
  ]);

  const statusOf = new Map(asmts.map((a) => [key(a.assessor_id, a.target_id), a.status]));
  const requested = new Set(ajuan.map((r) => key(r.assessor_id, r.target_id)));
  const count = new Map<string, { total: number; sent: number }>();
  for (const m of maps) {
    const k = key(m.assessor_id, m.target_id);
    const status = statusOf.get(k);
    if ((!m.mandatory && !requested.has(k)) || status === 'invalidated') continue;
    const c = count.get(m.assessor_id) ?? { total: 0, sent: 0 };
    c.total++;
    if (status === 'submitted') c.sent++;
    count.set(m.assessor_id, c);
  }
  return count;
}

/** Penilai ini sudah mengirim semua penilaian yang dihitung? Menentukan perlu tidaknya kiriman langsung. */
export async function hasFinishedDuties(db: Admin, assessorId: string): Promise<boolean> {
  const p = await openPeriod(db);
  const c = p && (await countDuties(db, p, assessorId)).get(assessorId);
  return !!c && c.sent === c.total;
}

/** Keadaan lengkap semua penilai. Kosong bila form 360° sedang tidak dibuka. */
export async function loadTaskSnapshot(db: Admin): Promise<TaskSnapshot> {
  const p = await openPeriod(db);
  if (!p) return EMPTY;
  const [count, emps, emails] = await Promise.all([
    countDuties(db, p),
    fetchAllPaged<{ id: string }>((from, to) =>
      db.from('employees').select('id').eq('is_active', true).order('id').range(from, to)),
    loadEmails(db),
  ]);

  const items = emps.flatMap((e): TaskItem[] => {
    const c = count.get(e.id);
    const email = emails.get(e.id);
    return c && email ? [{ email, total: c.total, done: c.sent === c.total }] : [];
  });
  return { period: p.label, deadline: p.assessment_deadline ? wibDay(p.assessment_deadline) : null, items };
}

export type SendResult = { ok: true; skipped?: true; sent?: number; saved?: number } | { ok: false; error: string };

/**
 * Tanpa TASK_MANAGER_URL & TASK_MANAGER_TOKEN: tidak melakukan apa pun. Pesan galat tidak memuat kode rahasia atau email.
 * `baseUrl` = alamat aplikasi ini, untuk tombol "Buka Infarm 360".
 */
export async function sendTaskSnapshot(db: Admin, baseUrl: string): Promise<SendResult> {
  const url = process.env.TASK_MANAGER_URL?.trim();
  const token = process.env.TASK_MANAGER_TOKEN?.trim();
  if (!url && !token) return { ok: true, skipped: true };
  if (!url?.startsWith('https://') || !token || token.length < 32) return { ok: false, error: 'TASK_MANAGER_URL / TASK_MANAGER_TOKEN belum benar' };
  if (!baseUrl.startsWith('https://')) return { ok: false, error: 'Alamat aplikasi tidak terbaca' };

  // Dicatat SEBELUM membaca: dua kiriman yang bersusulan diurutkan menurut kapan datanya dibaca.
  const sentAt = new Date().toISOString();
  let snapshot: TaskSnapshot;
  try {
    snapshot = await loadTaskSnapshot(db);
  } catch {
    return { ok: false, error: 'Gagal membaca data penilaian, tidak ada yang dikirim' };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sent_at: sentAt, ...snapshot, url: `${baseUrl}/penilaian` }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return { ok: false, error: `Task Manager menjawab ${res.status}` };
    const out = (await res.json().catch(() => null)) as { tersimpan?: unknown } | null;
    return { ok: true, sent: snapshot.items.length, saved: typeof out?.tersimpan === 'number' ? out.tersimpan : undefined };
  } catch {
    return { ok: false, error: 'Task Manager tidak bisa dihubungi' };
  }
}
