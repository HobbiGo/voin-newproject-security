# 06 — VOIN Oracle

**Status:** Blueprint / belum diimplementasikan.

## Tujuan
Menghubungkan VOIN dengan data eksternal secara terukur dan dapat diverifikasi.

## Ruang lingkup
- Adapter API untuk sumber data yang disetujui.
- Validasi skema, timestamp, asal data, dan integritas.
- Penanganan data kedaluwarsa, konflik, dan kegagalan sumber.
- Kebijakan quorum atau multi-source untuk data penting.
- Monitoring dan audit perubahan data.

## Integrasi
VOIN Chain, Analytics, AI, Asset, Track, dan Pay bila relevan.

## Kriteria penerimaan
Setiap feed memiliki dokumentasi sumber, freshness, validasi, fallback, serta pengujian data palsu dan tidak tersedia.

## Batas keamanan
Oracle menyampaikan data eksternal; ia tidak otomatis menjamin data dunia nyata benar. Jangan menganggap satu sumber sebagai kebenaran mutlak.
