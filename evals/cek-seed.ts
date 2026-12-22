/** Memanggil alat langsung (tanpa AI) untuk melihat jawaban benar tiap alat. Jalankan: npx tsx evals/cek-seed.ts */
import { request } from 'node:http';
import { fakeToken } from './db-tiruan';
import { ID, type Who } from './seed';
import { CLIENT_ID, startMcp } from './server';

const CALLS: [Who, string, Record<string, unknown>][] = [
  ['tari', 'hasil_kuartal', {}], ['tari', 'bandingkan_kuartal', {}], ['tari', 'link_pdf', { kuartal: 'Q2 2026' }], ['tari', 'tugas_saya', {}],
  ['tari', 'rencana_pengembangan', {}], ['nilam', 'hasil_kuartal', {}], ['tari', 'hasil_kuartal', { kuartal: 'Q1 2026' }],
  ['surya', 'dashboard_tim', { kuartal: 'Q3 2026' }], ['surya', 'tren_tim', {}], ['surya', 'laporan_pegawai', { pegawai: 'Bima', kuartal: 'Q3 2026' }],
  ['surya', 'laporan_pegawai', { pegawai: 'Dimas', kuartal: 'Q3 2026' }], ['surya', 'laporan_pegawai', { pegawai: 'Dimas Kamboja', kuartal: 'Q3 2026' }],
  ['surya', 'laporan_pegawai', { pegawai: 'Tari', kuartal: 'Q4 2026' }], ['surya', 'laporan_pegawai', { pegawai: 'Wulan Teratai' }], ['surya', 'rencana_pegawai', {}],
  ['hana', 'dashboard_organisasi', { kuartal: 'Q3 2026' }], ['hana', 'dashboard_organisasi', { divisi: 'Pemasaran' }], ['hana', 'progress_360', {}],
  ['hana', 'daftar_belum_diringkas', {}], ['hana', 'laporan_pegawai', { pegawai: 'Dimas Cempaka', kuartal: 'Q2 2026' }],
  ['hana', 'laporan_pegawai', { pegawai: 'Dimas Cempaka', kuartal: 'Q3 2026' }], ['hana', 'bahan_ringkasan', { kode: 'UJI-09', jenis: 'aspek' }],
];

async function main() {
  const mcp = await startMcp();
  // Lewat node:http karena `fetch` sudah diganti database tiruan.
  const post = (who: Who, method: string, params: unknown) => new Promise<string>((ok, fail) => {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${fakeToken(ID[who], CLIENT_ID)}` };
    const r = request(mcp.url('cek'), { method: 'POST', headers }, (res) => {
      let s = '';
      res.setEncoding('utf8').on('data', (d: string) => { s += d; }).on('end', () => ok(s));
    });
    r.on('error', fail).end(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  });
  for (const who of ['tari', 'bima', 'surya', 'hana'] as const) {
    const list = JSON.parse(await post(who, 'tools/list', {})) as { result: { tools: { name: string }[] } };
    console.log(`${who}: ${list.result.tools.map((t) => t.name).join(', ')}`);
  }
  for (const [who, name, args] of CALLS) {
    const res = JSON.parse(await post(who, 'tools/call', { name, arguments: args })) as { result?: { content: { text: string }[] } };
    console.log(`\n## ${who} ${name} ${JSON.stringify(args)}\n${res.result?.content[0].text ?? JSON.stringify(res)}`);
  }
  const { problems, writes } = mcp.storeOf('cek');
  console.log('\nMasalah database tiruan:', problems, '| tulisan:', writes.length);
  mcp.close();
}

void main();
