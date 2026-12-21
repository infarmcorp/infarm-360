import { Plug } from 'lucide-react';
import { CARD, CardTitle } from '@/components/infarm-ui';
import { ClaudeCard, type ClaudeConnection } from './claude-card';

/** Kartu "Koneksi Claude": satu atau dua konektor berdampingan. */
export function ClaudeSection({ items }: { items: ClaudeConnection[] }) {
  return (
    <section className={CARD}>
      <CardTitle icon={Plug}>Koneksi Claude</CardTitle>
      <p className="mb-4 mt-1 text-xs text-ink-soft">
        {items.length > 1 && 'Dua konektor ini terpisah dan disambungkan sendiri-sendiri. '}
        Jawaban tersimpan di riwayat chat akun Claude Anda. Matikan izin pelatihan AI di Settings → Privacy pada Claude.
      </p>
      <div className={`grid grid-cols-1 items-start gap-4 ${items.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {items.map((c) => <ClaudeCard key={c.connector} {...c} />)}
      </div>
    </section>
  );
}
