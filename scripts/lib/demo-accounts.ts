/** Pagar akun contoh (scripts/seed.ts, scripts/ganti-sandi-contoh.ts) — logika murni, diuji tests/demo-accounts.test.ts. */
export const PRODUCTION_REF = 'beajoczjpywozavatzmf';
export const STAGING_REF = 'twgdlhmsoifvmiqpkqsr';
export const MIN_DEMO_PASSWORD = 12;

export function envFrom(text: string): Record<string, string> {
  return Object.fromEntries(text.split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter((m) => m !== null).map((m) => [m[1], m[2].trim()]));
}

/** Sandi akun contoh; melempar bila kosong atau terlalu pendek. Nilainya tidak pernah ikut di pesan. */
export function demoPassword(env: Record<string, string | undefined>): string {
  const pw = (env.SEED_DEMO_PASSWORD ?? '').trim();
  if (!pw || pw.startsWith('<')) throw new Error('BATAL: isi SEED_DEMO_PASSWORD dulu (lihat .env.example).');
  if (pw.length < MIN_DEMO_PASSWORD) throw new Error(`BATAL: SEED_DEMO_PASSWORD minimal ${MIN_DEMO_PASSWORD} karakter.`);
  return pw;
}

export function refuseProduction(url: string | undefined): string {
  if (!url) throw new Error('BATAL: NEXT_PUBLIC_SUPABASE_URL belum diisi.');
  if (url.toLowerCase().includes(PRODUCTION_REF)) throw new Error('BATAL: ini project production. Akun contoh hanya untuk pengembangan dan staging.');
  return url;
}

export function stagingOnly(url: string | undefined): string {
  if (!url || new URL(url).hostname !== `${STAGING_REF}.supabase.co`) throw new Error('BATAL: alamat database bukan project staging.');
  return url;
}
