# 08 — VOIN Chain

**Status:** Blueprint / implementasi jaringan harus diverifikasi terpisah.

## Tujuan
Menjadi lapisan blockchain untuk pencatatan transaksi dan eksekusi aturan on-chain VOIN, dengan jalur migrasi tanda tangan pascakuantum yang mempertimbangkan kompatibilitas jaringan.

## Ruang lingkup
- Dokumentasi arsitektur jaringan, konsensus, node, chain ID, account model, dan format transaksi.
- Transaction lifecycle, nonce, fee, finality, dan event indexing.
- Wallet/key integration melalui komponen aman; inventarisasi ECDSA/secp256k1 dan seluruh titik verifikasi tanda tangan.
- Evaluasi ML-DSA (FIPS 204) atau skema tanda tangan PQC lain yang distandardisasi untuk transaksi dan autentikasi validator. Perubahan memerlukan dukungan protokol, format transaksi, address/key handling, validator, explorer, bridge, dan tooling.
- ML-KEM (FIPS 203) hanya untuk pembentukan kunci kanal komunikasi bila sesuai; bukan algoritma tanda tangan transaksi.
- Rancang fase transisi/hybrid hanya bila seluruh node memverifikasi skema dengan aturan konsensus yang sama. Definisikan aktivasi, versi transaksi, biaya/ukuran signature, batas gas, dan penanganan wallet lama.
- Smart contract lifecycle: review, test, audit, dan upgrade policy.
- Monitoring node dan rekonsiliasi data chain.

## Integrasi
VOIN Quantum, Shield, Identity, Oracle, Asset, Pay, dan Governance.

## Kriteria penerimaan
Node dan endpoint terverifikasi, testnet reproducible, transaksi dapat diverifikasi di explorer, pengujian signature lintas node/client lulus, simulasi migrasi wallet dan validator lulus, serta kontrak melewati audit sebelum produksi.

## Batas keamanan
Dashboard atau simulasi tidak boleh disebut transaksi on-chain. Jangan menanam private key di kode atau workflow. Mengubah wallet client saja tidak membuat chain tahan-kuantum; seluruh aturan verifikasi dan konsensus harus mendukung migrasi.