/**
 * Menjalankan pertanyaan eval: Claude (lewat Claude Code CLI) → route MCP asli → data rekaan.
 *   npx tsx evals/jalankan.ts                 semua pertanyaan
 *   npx tsx evals/jalankan.ts P01,A05         sebagian (digabung ke hasil yang sudah ada)
 * Tiap pertanyaan diulang EVAL_ULANG kali (bawaan 3); id hasil = P01-1, P01-2, …
 * Lingkungan: EVAL_MODEL (bawaan claude-sonnet-5-5), EVAL_PARALEL (bawaan 6). Butuh CLI `claude` yang sudah login.
 * Memakai kuota Claude akun yang login. Hasil: evals/hasil/hasil.json, dinilai oleh evals/nilai.ts.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeToken } from './db-tiruan';
import { ID } from './seed';
import { CLIENT_ID, startMcp } from './server';
import type { Hasil, Panggilan, Soal } from './tipe';

const HERE = join(process.cwd(), 'evals'); // dijalankan dari akar repo
const MODEL = process.env.EVAL_MODEL ?? 'claude-sonnet-5-5';
const PARALEL = Number(process.env.EVAL_PARALEL ?? 6);
const ULANG = Number(process.env.EVAL_ULANG ?? 3);
const BATAS_MS = 150_000;
const OUT = join(HERE, 'hasil', 'hasil.json');
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PREFIX = 'mcp__infarm__';

/** claude.exe dipanggil langsung supaya tanda baca di argumen tidak ditafsirkan shell Windows. */
function claudeBin(): string {
  if (process.platform !== 'win32') return 'claude';
  const cmd = execFileSync('where', ['claude'], { encoding: 'utf8' }).split(/\r?\n/)[0];
  const exe = join(cmd, '..', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  return existsSync(exe) ? exe : 'claude.exe';
}

type Block = { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean };
type Event = {
  type: string; subtype?: string; tools?: string[]; mcp_servers?: { name: string; status: string }[]; message?: { content: Block[] | string };
  result?: string; usage?: Record<string, number>; num_turns?: number; is_error?: boolean;
};
const textOf = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? (c as Block[]).map((b) => b.text ?? '').join('') : '');

function parse(out: string): Pick<Hasil, 'panggilan' | 'jawaban' | 'token' | 'alat_tersedia' | 'galat'> {
  const panggilan: Panggilan[] = [], byId = new Map<string, Panggilan>();
  let jawaban = '', alat: string[] = [], galat: string | null = 'tidak ada hasil akhir';
  const token = { masuk: 0, keluar: 0 };
  for (const line of out.split('\n').filter((l) => l.startsWith('{'))) {
    const e = JSON.parse(line) as Event;
    if (e.type === 'system' && e.subtype === 'init') {
      alat = (e.tools ?? []).filter((t) => t.startsWith(PREFIX)).map((t) => t.slice(PREFIX.length));
    }
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use') {
        const p: Panggilan = { tool: b.name!.replace(PREFIX, ''), param: b.input ?? {}, gagal: false, jawaban_alat: '' };
        panggilan.push(p);
        byId.set(b.id!, p);
      } else if (b.type === 'tool_result') {
        const p = byId.get(b.tool_use_id!);
        if (p) { p.gagal = b.is_error === true; p.jawaban_alat = textOf(b.content); }
      }
    }
    if (e.type === 'result') {
      jawaban = e.result ?? '';
      const u = e.usage ?? {};
      token.masuk = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      token.keluar = u.output_tokens ?? 0;
      galat = e.is_error ? jawaban || e.subtype || 'galat' : null;
    }
  }
  return { panggilan, jawaban, token, alat_tersedia: alat, galat };
}

async function main() {
  const soal = JSON.parse(readFileSync(join(HERE, 'pertanyaan.json'), 'utf8')) as Soal[];
  const pilih = process.argv[2]?.split(',');
  const semua = Array.from({ length: ULANG }, (_, i) => soal.map((s) => ({ ...s, id: `${s.id}-${i + 1}` }))).flat();
  const antre = semua.filter((s) => !pilih || pilih.includes(s.id.split('-')[0]));
  const jumlah = antre.length, bin = claudeBin(), mcp = await startMcp();
  // Folder kerja di luar repo, supaya CLAUDE.md dan memori proyek tidak ikut terbaca.
  const dir = mkdtempSync(join(tmpdir(), 'eval-mcp-'));

  /** Petunjuk server dibaca lewat MCP dan diberikan utuh: CLI memotong petunjuk panjang, claude.ai punya cara sendiri. */
  const petunjuk = (s: Soal, headers: Record<string, string>) => new Promise<string>((ok, fail) => {
    const r = request(mcp.url(s.id), { method: 'POST', headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (res) => {
      let t = '';
      res.setEncoding('utf8').on('data', (d: string) => { t += d; })
        .on('end', () => ok((JSON.parse(t) as { result: { instructions: string } }).result.instructions));
    });
    r.on('error', fail).end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'eval', version: '1' } } }));
  });

  const satu = async (s: Soal): Promise<Hasil> => {
    const headers = { Authorization: `Bearer ${fakeToken(ID[s.penanya], CLIENT_ID)}` }, cfg = join(dir, `${s.id}.json`);
    writeFileSync(cfg, JSON.stringify({ mcpServers: { infarm: { type: 'http', url: mcp.url(s.id), headers } } }));
    const hariIni = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const sistem = `Anda adalah Claude, asisten AI di aplikasi chat claude.ai. Hari ini ${hariIni}. Pengguna menghubungkan konektor "infarm". Petunjuk dari konektor itu:\n\n${await petunjuk(s, headers)}`;
    const mulai = Date.now();
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((ok, fail) => {
      const p = spawn(bin, ['-p', '--model', MODEL, '--tools', '', '--strict-mcp-config', '--mcp-config', cfg, '--allowedTools', 'mcp__infarm', '--setting-sources', '',
        '--system-prompt', sistem, '--disable-slash-commands', '--no-session-persistence', '--output-format', 'stream-json', '--verbose'],
      { cwd: dir, windowsHide: true, timeout: BATAS_MS });
      let o = '', e = '';
      p.stdout.setEncoding('utf8').on('data', (d: string) => { o += d; });
      p.stderr.setEncoding('utf8').on('data', (d: string) => { e += d; });
      p.on('error', fail).on('close', () => ok({ stdout: o, stderr: e }));
      p.stdin.end(s.pertanyaan);
    });
    // CLI menyisipkan email akun yang login ke konteks; repo publik, jadi jangan sampai tersimpan di hasil.
    const r = parse(stdout.replace(EMAIL, '(email akun)')), store = mcp.storeOf(s.id);
    return {
      id: s.id, model: MODEL, detik: Math.round((Date.now() - mulai) / 100) / 10, ...r, galat: r.galat && `${r.galat} ${stderr.slice(0, 300)}`.trim(),
      tulisan: store.writes, masalah_db: store.problems,
    };
  };

  const hasil = new Map<string, Hasil>();
  if (pilih && existsSync(OUT)) for (const h of JSON.parse(readFileSync(OUT, 'utf8')) as Hasil[]) hasil.set(h.id, h);
  await Promise.all(Array.from({ length: Math.min(PARALEL, jumlah) }, async () => {
    for (let s = antre.shift(); s; s = antre.shift()) {
      const h = await satu(s);
      hasil.set(s.id, h);
      console.log(`${h.id} ${h.detik} dtk, ${h.alat_tersedia.length} alat | ${h.panggilan.map((p) => `${p.tool}(${JSON.stringify(p.param)})${p.gagal ? '!' : ''}`).join(' > ') || '(tanpa alat)'}${h.galat ? ` GALAT: ${h.galat}` : ''}`);
    }
  }));
  mcp.close();
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(HERE, 'hasil'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify([...hasil.values()].sort((a, b) => a.id.localeCompare(b.id)), null, 1)}\n`);
}

void main();
