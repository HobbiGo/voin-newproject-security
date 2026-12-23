# 03 — VOIN Identity

**Status:** Blueprint / belum diimplementasikan.

## Tujuan
Menyediakan identitas digital dan autentikasi yang konsisten untuk pengguna serta layanan VOIN dengan jalur migrasi tanda tangan pascakuantum.

## Ruang lingkup
- Registrasi dan autentikasi akun.
- MFA/passkey dan pemulihan akun yang aman.
- Role dan permission dengan prinsip least privilege.
- Verifikasi identitas sesuai kebutuhan layanan dan aturan privasi.
- Session management, audit log, dan pencabutan akses.
- Rancang dukungan ML-DSA (FIPS 204) untuk tanda tangan identitas/credential setelah evaluasi format, interoperabilitas, dan dukungan client.
- Simpan metadata algoritma, versi, key ID, masa berlaku, dan status pencabutan pada credential; sediakan migrasi serta rotasi kunci.
- Pertahankan kompatibilitas sementara dengan identitas lama melalui masa transisi yang dibatasi dan kebijakan anti-downgrade.

## Integrasi
VOIN Quantum, Shield, Vault, Pay, Governance, dan dashboard VOIN.

## Kriteria penerimaan
Alur autentikasi diuji, kontrol akses diuji per peran, sesi dapat dicabut, data pribadi diminimalkan, tanda tangan credential diverifikasi lintas implementasi, dan rotasi/pencabutan kunci teruji.

## Batas keamanan
Jangan menyimpan password dalam bentuk plaintext. Verifikasi identitas tidak boleh mengumpulkan data lebih banyak dari yang diperlukan. ML-DSA bukan pengganti MFA atau kontrol akun.