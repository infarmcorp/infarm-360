/**
 * Simpan ringkasan laporan PER ISIAN — logika murni (tanpa React/DB), diuji tests/summary-merge.test.ts.
 *
 * Tiap perubahan membawa `base` = isi yang terakhir dilihat penulisnya. Bila isi tersimpan sudah lain, isian itu tidak
 * ditimpa; isi terbarunya dikembalikan sebagai bentrok. Aturan yang sama dijalankan database (final_report_merge_content,
 * 0080); `mergeChanges` hanya cadangan selama fungsi itu belum terpasang.
 */
export type SummaryChange = { base: string; value: string };
export type SummaryChanges = Record<string, SummaryChange>;
/** Kunci isian → isi terbaru di database (kosong = baru dikosongkan orang lain). */
export type SummaryConflicts = Record<string, string>;

export const cleanSummary = (s: string | null | undefined) => (s ?? '').replace(/\r/g, '').trim();

export function mergeChanges(current: Record<string, string> | undefined, changes: SummaryChanges) {
  const next: Record<string, string> = { ...current };
  const conflicts: SummaryConflicts = {};
  let saved = 0;
  for (const [k, c] of Object.entries(changes)) {
    const now = cleanSummary(next[k]);
    const value = cleanSummary(c.value);
    if (value === now) continue;
    if (now !== cleanSummary(c.base)) { conflicts[k] = now; continue; }
    if (value) next[k] = value; else delete next[k];
    saved++;
  }
  return { next, conflicts, saved };
}

/* ───────────── keadaan editor ───────────── */

export type EditorState = {
  /** Ketikan di layar. */
  vals: Record<string, string>;
  /** Isi tersimpan yang terakhir dilihat pengguna. */
  base: Record<string, string>;
  conflicts: SummaryConflicts;
};

const without = (c: SummaryConflicts, key: string) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== key));

export function openEditor(keys: string[], stored: Record<string, string>): EditorState {
  const all = Object.fromEntries(keys.map((k) => [k, stored[k] ?? '']));
  return { vals: all, base: all, conflicts: {} };
}

/** Isian yang ketikannya belum tersimpan dan tidak sedang bentrok. */
export function unsaved(s: EditorState): SummaryChanges {
  return Object.fromEntries(Object.keys(s.vals)
    .filter((k) => !(k in s.conflicts) && cleanSummary(s.vals[k]) !== cleanSummary(s.base[k]))
    .map((k) => [k, { base: s.base[k] ?? '', value: s.vals[k] }]));
}

/** Data terbaru dari server: isian yang tidak sedang diubah ikut diperbarui, ketikan yang belum tersimpan tetap. */
export function adopt(s: EditorState, keys: string[], stored: Record<string, string>): EditorState {
  const out: EditorState = { vals: {}, base: {}, conflicts: {} };
  for (const k of keys) {
    const latest = stored[k] ?? '';
    const val = s.vals[k] ?? latest;
    const dirty = cleanSummary(val) !== cleanSummary(s.base[k]);
    if (k in s.conflicts && cleanSummary(val) !== cleanSummary(latest)) {
      out.vals[k] = val; out.base[k] = s.base[k] ?? ''; out.conflicts[k] = latest;
    } else if (dirty && cleanSummary(val) !== cleanSummary(latest)) {
      out.vals[k] = val; out.base[k] = s.base[k] ?? '';
    } else {
      // Sama isinya: biarkan ketikan apa adanya (spasi di ujung) supaya kursor tak melompat.
      out.vals[k] = cleanSummary(val) === cleanSummary(latest) ? val : latest;
      out.base[k] = latest;
    }
  }
  return out;
}

/** Sesudah server menjawab: yang tersimpan menjadi dasar baru, yang bentrok menunggu pilihan pengguna. */
export function settle(s: EditorState, sent: SummaryChanges, conflicts: SummaryConflicts = {}): EditorState {
  const base = { ...s.base };
  for (const [k, c] of Object.entries(sent)) if (!(k in conflicts)) base[k] = c.value;
  return { ...s, base, conflicts: { ...s.conflicts, ...conflicts } };
}

export const typeInto = (s: EditorState, key: string, value: string): EditorState => ({ ...s, vals: { ...s.vals, [key]: value } });

/** Bentrok: buang ketikan sendiri, pakai isi terbaru. */
export const takeLatest = (s: EditorState, key: string): EditorState => ({
  vals: { ...s.vals, [key]: s.conflicts[key] ?? '' }, base: { ...s.base, [key]: s.conflicts[key] ?? '' }, conflicts: without(s.conflicts, key),
});

/** Bentrok: isi terbaru sudah dilihat, ketikan sendiri yang dipakai (disimpan di atas isi terbaru itu). */
export const keepMine = (s: EditorState, key: string): EditorState => ({
  ...s, base: { ...s.base, [key]: s.conflicts[key] ?? '' }, conflicts: without(s.conflicts, key),
});
