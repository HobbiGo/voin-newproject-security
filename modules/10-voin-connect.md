# 10 — VOIN Connect

**Status:** Blueprint / belum diimplementasikan.

## Tujuan
Menjadi lapisan konektivitas API, Web3, dan IoT antar layanan VOIN dengan autentikasi perangkat dan kanal komunikasi yang dapat bermigrasi ke kriptografi pascakuantum.

## Ruang lingkup
- API gateway dan dokumentasi OpenAPI.
- Service-to-service authentication dan identitas perangkat.
- Webhook bertanda tangan, retry, idempotency, dan rate limits.
- Adapter perangkat IoT dengan registrasi, rotasi credential, dan pencabutan perangkat.
- Inventarisasi TLS, sertifikat, kunci, protokol, dan library pada seluruh koneksi.
- Evaluasi ML-KEM (FIPS 203) untuk pembentukan kunci kanal komunikasi serta ML-DSA (FIPS 204) untuk autentikasi/tanda tangan pesan pada protokol yang mendukungnya.
- Definisikan format versi, key ID, validasi timestamp/nonce, replay protection, dan kebijakan migrasi/hybrid tanpa downgrade diam-diam.
- Versioning dan lifecycle integrasi.

## Integrasi
VOIN Quantum, Identity, Shield, Chain, Cloud, Track, dan Oracle.

## Kriteria penerimaan
API contract diuji, webhook tahan replay, perangkat dapat dicabut, rotasi kunci teruji, interoperabilitas PQC/hybrid diuji pada client yang didukung, serta monitoring dan dokumentasi tersedia.

## Batas keamanan
Jangan menerima perintah perangkat yang tidak terautentikasi. Batasi akses jaringan dan validasi seluruh payload. Jangan menganggap semua perangkat IoT lama mampu menjalankan algoritma PQC; sediakan gateway kompatibilitas yang aman dan masa dukungan yang jelas.