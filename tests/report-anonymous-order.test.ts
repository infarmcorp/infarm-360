import { describe, expect, it } from 'vitest';
import { anonymousOrder } from '@/lib/report';

/** Urutan komentar anonim tak boleh mengikuti urutan penilai: urutan masuk apa pun menghasilkan urutan yang sama. */
describe('anonymousOrder', () => {
  const a = { rating: 3, comment: 'Baik' }, b = { rating: 5, comment: 'Rapi' }, c = { rating: 5, comment: 'Cepat' }, d = { rating: null, comment: 'Tanpa rating' };
  it('rating tertinggi dulu, lalu abjad, apa pun urutan penilainya', () => {
    const want = [c, b, a, d];
    for (const input of [[a, b, c, d], [d, c, b, a], [b, d, a, c]]) expect(anonymousOrder(input)).toEqual(want);
  });
  it('tidak mengubah daftar asal', () => {
    const input = [a, b];
    anonymousOrder(input);
    expect(input).toEqual([a, b]);
  });
});
