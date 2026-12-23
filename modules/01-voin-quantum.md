# 01 — VOIN Quantum

**Status:** Blueprint / belum diimplementasikan. Targetnya adalah membangun kemampuan post-quantum cryptography (PQC), bukan mengklaim VOIN sudah tahan-kuantum.

## Tujuan
Menjadi pusat kebijakan kriptografi pascakuantum untuk seluruh ekosistem VOIN, termasuk inventarisasi, pemilihan algoritma, migrasi, interoperabilitas, dan crypto-agility.

## Standar dan peran algoritma
- **ML-KEM (FIPS 203):** pembentukan/enkapsulasi kunci bersama untuk kanal komunikasi dan pertukaran kunci. ML-KEM bukan algoritma tanda tangan.
- **ML-DSA (FIPS 204):** tanda tangan digital untuk identitas layanan, artefak, dan transaksi/protokol yang mendukungnya.
- **SLH-DSA (FIPS 205):** opsi tanda tangan berbasis hash untuk kebutuhan diversifikasi dan profil risiko tertentu; evaluasi ukuran serta performanya.
- Gunakan implementasi pustaka kriptografi yang terpelihara dan tervalidasi sesuai kebutuhan; jangan membuat algoritma kriptografi sendiri.
- Tetapkan parameter, encoding, format kunci, dan versi protokol secara eksplisit. Jangan mengasumsikan semua jaringan blockchain atau wallet mendukung algoritma tersebut.

## Arsitektur sistem
1. **Crypto inventory:** inventarisasi seluruh penggunaan ECDSA/secp256k1, RSA, ECC, TLS, sertifikat, hashing, tanda tangan, KDF, backup, dan dependensi.
2. **Crypto policy/registry:** satu registry versi algoritma, parameter, key ID, masa berlaku, status, dan kebijakan deprecation. Dilarang downgrade diam-diam.
3. **Key lifecycle:** pembuatan, distribusi, penyimpanan, rotasi, pencabutan, backup, pemulihan, dan pemusnahan kunci; private key tidak pernah masuk Git, log, atau dashboard.
4. **Hybrid migration:** selama masa transisi, gunakan skema hybrid klasik + PQC hanya jika protokol dan implementasi mendukung kombinasi yang terdefinisi serta tervalidasi. Verifikasi kedua sisi dan cegah downgrade.
5. **Crypto-agility:** layanan dapat mengganti algoritma/versi melalui konfigurasi terkontrol tanpa mengubah format data secara tidak kompatibel.
6. **Monitoring:** catat algoritma dan versi yang digunakan tanpa mencatat material rahasia; beri peringatan untuk algoritma usang atau konfigurasi downgrade.

## Tahapan implementasi
- Tahap 1 — inventarisasi dan threat model, termasuk risiko harvest-now-decrypt-later.
- Tahap 2 — proof-of-concept ML-KEM untuk kanal komunikasi internal dan ML-DSA untuk tanda tangan artefak/identitas.
- Tahap 3 — uji hybrid, interoperabilitas, ukuran pesan, latency, beban CPU/memori, rotasi dan pemulihan.
- Tahap 4 — integrasi bertahap ke Identity, Shield, Vault, Chain, Cloud, dan Connect.
- Tahap 5 — migrasi data/protokol, deprecate algoritma lama sesuai kompatibilitas, audit independen, dan rencana rollback.

## Integrasi
VOIN Shield, Identity, Vault, Chain, Cloud, dan Connect. Semua modul wajib mengonsumsi kebijakan crypto registry, bukan memilih algoritma sendiri-sendiri.

## Kriteria penerimaan
- Inventaris kriptografi dan threat model disetujui.
- Implementasi menggunakan standar NIST dan pustaka tepercaya; versi/parameter dikunci.
- Uji interoperabilitas, known-answer test, negative test, downgrade resistance, rotasi, backup/restore, dan performance lulus.
- Protokol transaksi dan wallet diuji end-to-end; tanda tangan dapat diverifikasi oleh seluruh node/validator yang relevan.
- Tinjauan kriptografi independen dan dokumentasi migrasi/rollback selesai.

## Batas keamanan
Jangan menyebut VOIN quantum-resistant sebelum implementasi menyeluruh, integrasi protokol, pengujian, dan audit selesai. ML-KEM tidak menggantikan tanda tangan transaksi. Mengganti algoritma wallet saja tidak otomatis membuat blockchain tahan-kuantum. Jangan membuat atau menyimpan private key di repository.