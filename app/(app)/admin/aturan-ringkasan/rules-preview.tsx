import { parseMarkdown, type Inline } from '@/lib/simple-markdown';

/** Pratinjau rapi dokumen aturan (judul, poin, tebal). Tanpa hook; aman server/klien. */
export function RulesPreview({ doc }: { doc: string }) {
  const blocks = parseMarkdown(doc);
  if (!blocks.length) return <p className="text-[13px] text-ink-soft">Belum ada isi.</p>;
  return (
    <div className="text-[13px] leading-relaxed text-ink space-y-2.5">
      {blocks.map((b, i) => {
        if (b.kind === 'heading') {
          const cls = b.level === 1 ? 'text-[18px] font-bold pt-1' : b.level === 2 ? 'text-[15px] font-bold pt-3 border-t border-line-soft' : 'text-[13px] font-bold pt-1';
          // h3/h4 = Montserrat (aturan font judul design system).
          return b.level === 1
            ? <h3 key={i} className={`text-ink ${cls}`}>{inline(b.text)}</h3>
            : <h4 key={i} className={`text-ink ${cls}`}>{inline(b.text)}</h4>;
        }
        if (b.kind === 'bullets') return <ul key={i} className="list-disc pl-5 space-y-1">{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>;
        if (b.kind === 'numbered') return <ol key={i} className="list-decimal pl-5 space-y-1">{b.items.map((it, j) => <li key={j} value={Number(it.n)}>{inline(it.text)}</li>)}</ol>;
        return <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l)}</span>)}</p>;
      })}
    </div>
  );
}

function inline(parts: Inline[]) {
  return parts.map((p, i) => (p.bold ? <strong key={i} className="font-semibold">{p.text}</strong> : <span key={i}>{p.text}</span>));
}
