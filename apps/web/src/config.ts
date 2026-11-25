// Company + instrument details printed on nota and XRF reports.
// TODO: fill with the real data before go-live.
export const COMPANY = {
  nama: 'RAJA EMAS INDONESIA',
  alamat: 'Alamat kantor pusat (isi di apps/web/src/config.ts)',
};

export const XRF_INSTRUMENT = {
  alat: 'LANscientific XRF (isi model)',
  software: 'PEDX',
  noSeri: '—',
  kalibrasi: '—',
  catatan:
    'XRF mengukur kadar di permukaan pada titik yang ditembak; karena itu beberapa titik diuji dan kadar laporan adalah rata-rata seluruh titik.',
};

// Logo from rajaemas.id (light artwork, use on the dark purple background).
// TODO: copy the file into apps/web/public/ and point this at '/logo.png'.
export const LOGO_URL = 'https://rajaemas.id/raja-emas-indonesia-logo.png';
