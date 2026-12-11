const { terbilang } = require('../../../src/utils/terbilang');

describe('terbilang', () => {
  test('writes an amount in Indonesian words with "rupiah"', () => {
    expect(terbilang(3318900)).toBe('Tiga juta tiga ratus delapan belas ribu sembilan ratus rupiah');
    expect(terbilang(199800000)).toBe('Seratus sembilan puluh sembilan juta delapan ratus ribu rupiah');
    expect(terbilang(2500000000)).toBe('Dua miliar lima ratus juta rupiah');
  });

  test('uses se- for one hundred and one thousand, and the teens', () => {
    expect(terbilang(1100)).toBe('Seribu seratus rupiah');
    expect(terbilang(1001001)).toBe('Satu juta seribu satu rupiah');
    expect(terbilang(11)).toBe('Sebelas rupiah');
    expect(terbilang(115)).toBe('Seratus lima belas rupiah');
  });

  test('zero, decimals and negative amounts', () => {
    expect(terbilang(0)).toBe('Nol rupiah');
    expect(terbilang(1500.75)).toBe('Seribu lima ratus rupiah');
    expect(terbilang(-2000)).toBe('Minus dua ribu rupiah');
    expect(terbilang(25, '')).toBe('Dua puluh lima');
  });
});
