'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AlertTriangle } from 'lucide-react';
import { GOOGLE_CALLBACK_PATH, GOOGLE_NEXT_COOKIE, googleErrorMessage } from '@/lib/auth/google-login';

/** "Masuk dengan Google" di atas form sandi (masa transisi). `initialError` = kode dari /auth/google. */
export function GoogleButton({ next, initialError }: { next: string; initialError?: string }) {
  const [error, setError] = useState<string | null>(googleErrorMessage(initialError));
  const [loading, setLoading] = useState(false);

  async function start() {
    setLoading(true);
    setError(null);
    try {
      document.cookie = `${GOOGLE_NEXT_COOKIE}=${encodeURIComponent(next)}; path=/; max-age=600; samesite=lax`;
      const { error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        // select_account: di komputer bersama, selalu pilih akun dulu — tak langsung memakai Gmail yang terbuka.
        options: { redirectTo: `${window.location.origin}${GOOGLE_CALLBACK_PATH}`, queryParams: { prompt: 'select_account' } },
      });
      if (!error) return; // browser berpindah ke Google
    } catch { /* pesan di bawah */ }
    setLoading(false);
    setError(googleErrorMessage('gagal'));
  }

  return (
    <div className="space-y-3 mb-3">
      {error && <p className="flex items-start gap-1.5 rounded-control bg-danger-tint px-3 py-2 text-xs text-danger-ink font-semibold"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />{error}</p>}
      <button
        type="button"
        onClick={start}
        disabled={loading}
        className="w-full min-h-9 flex items-center justify-center gap-2 bg-surface hover:bg-infarm-surface border border-line-strong disabled:opacity-60 text-ink text-[13px] font-bold rounded-xl transition-colors"
      >
        <GoogleLogo />{loading ? 'Membuka Google…' : 'Masuk dengan Google'}
      </button>
      <div className="flex items-center gap-3 text-xs text-ink-soft">
        <span className="h-px flex-1 bg-line" />atau dengan sandi<span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 32 47 24.6z" />
      <path fill="#FBBC05" d="M10.5 28.6a14.5 14.5 0 0 1 0-9.2l-8-6.2a24 24 0 0 0 0 21.6l8-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
