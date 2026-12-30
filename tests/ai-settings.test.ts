import { describe, it, expect } from 'vitest';
import { makeClient } from './helpers/mock-supabase';
import { loadAiSettings, defaultAiSettings, thinkingFor, effectivePrices, composePrompt } from '@/lib/ai/settings';
import { ASPECT_PROMPT, NOTES_PROMPT, RULES_PROMPT } from '@/lib/ai/summary-prompt';

const ROW = {
  model: 'gemini-2.5-flash', price_input_usd: '0.3000', price_output_usd: '2.5000', usd_idr: '16500.00',
  aspect_prompt: 'Prompt aspek tersimpan cukup panjang', qual_prompt: 'Prompt kualitatif tersimpan panjang', version: 3,
  updated_by_name: 'HRD Uji', updated_at: '2026-11-12T03:00:00Z',
};

describe('loadAiSettings', () => {
  it('tabel belum ada (migrasi 0060) → bawaan, source missing', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.ai_settings'" } }] } }));
    expect(s.source).toBe('missing');
    expect(s.model).toBe(''); // tak ada model bawaan — HRD wajib memilih
    expect(s.aspectPrompt).toBe(ASPECT_PROMPT);
  });
  it('belum ada baris → bawaan', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: null }] } }));
    expect(s).toEqual(defaultAiSettings('default'));
  });
  it('baris tersimpan → angka numerik dari string', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: ROW }] } }));
    expect(s).toMatchObject({ source: 'db', model: 'gemini-2.5-flash', priceIn: 0.3, priceOut: 2.5, usdIdr: 16500, version: 3 });
  });
  it('id model tersimpan berbentuk tak sah → dianggap belum dipilih (prompt tetap)', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: { ...ROW, model: '../evil?x=1' } }] } }));
    expect(s.model).toBe('');
    expect(s.aspectPrompt).toBe(ROW.aspect_prompt);
  });
  it('kolom 0064 belum ada → baca kolom lama; aturan umum & prompt kesimpulan = bawaan, tak bisa disimpan', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [
      { data: null, error: { code: '42703', message: 'column ai_settings.rules_prompt does not exist' } },
      { data: ROW },
    ] } }));
    expect(s).toMatchObject({ source: 'db', promptsReady: false, rulesPrompt: RULES_PROMPT, notesPrompt: NOTES_PROMPT, aspectPrompt: ROW.aspect_prompt });
  });
  it('kolom 0064 ada: isi tersimpan dipakai; kosong → bawaan', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: { ...ROW, rules_prompt: 'ATURAN TERSIMPAN', notes_prompt: null } }] } }));
    expect(s).toMatchObject({ promptsReady: true, rulesPrompt: 'ATURAN TERSIMPAN', notesPrompt: NOTES_PROMPT });
  });
  it('aturan umum ditempel di depan prompt tugas', () => {
    expect(composePrompt('ATURAN', 'TUGAS')).toBe('ATURAN\n\nTUGAS');
    expect(composePrompt('  ', 'TUGAS')).toBe('TUGAS');
  });
  it('model baru (tak dikenal kode) diterima apa adanya', async () => {
    const s = await loadAiSettings(makeClient({ tables: { ai_settings: [{ data: { ...ROW, model: 'gemini-3.8-flash' } }] } }));
    expect(s.model).toBe('gemini-3.8-flash');
  });
  it('thinking: tingkat terendah yang didukung model dikenal; model tak dikenal = bawaan', () => {
    expect(thinkingFor('gemini-2.5-flash')).toBe('off');
    expect(thinkingFor('gemini-2.5-pro')).toBe('auto');
    expect(thinkingFor('gemini-3.8-flash')).toBe('low');
    expect(thinkingFor('gemini-3.1-flash-lite')).toBe('minimal');
    expect(thinkingFor('gemini-9-baru')).toBe('auto');
  });
});

describe('effectivePrices', () => {
  it('harga isian dipakai bila ada', () => {
    expect(effectivePrices({ model: 'gemini-3.1-flash-lite', priceIn: 1, priceOut: 2, usdIdr: 16000 })).toEqual({ priceIn: 1, priceOut: 2, usdIdr: 16000, priced: true });
  });
  it('harga kosong → harga resmi model yang diketahui', () => {
    expect(effectivePrices({ model: 'gemini-3.1-flash-lite', priceIn: 0, priceOut: 0, usdIdr: 16500 })).toEqual({ priceIn: 0.25, priceOut: 1.5, usdIdr: 16500, priced: true });
  });
  it('harga kosong + model tak dikenal → priced false', () => {
    expect(effectivePrices({ model: 'gemini-9-baru', priceIn: 0, priceOut: 0, usdIdr: 16500 }).priced).toBe(false);
  });
});
