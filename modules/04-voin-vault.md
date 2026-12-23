# 04 — VOIN Vault

**Status:** Blueprint / belum diimplementasikan.

## Tujuan
Menyediakan penyimpanan dokumen dan data dengan enkripsi, kontrol akses, serta rencana migrasi pascakuantum untuk data yang harus dirahasiakan dalam jangka panjang.

## Ruang lingkup
- Upload, download, metadata, dan pengelolaan versi.
- Enkripsi saat transit dan saat tersimpan menggunakan desain envelope encryption; pisahkan data key dari key-encryption key.
- Manajemen kunci terpisah dari penyimpanan data, dengan rotasi, pencabutan, backup, dan pemulihan teruji.
- Evaluasi ML-KEM (FIPS 203) untuk pembentukan/enkapsulasi kunci pada protokol yang kompatibel; jangan menggunakannya sebagai enkripsi file langsung atau tanda tangan.
- Rancang re-wrapping/rotasi key-encryption key agar data lama dapat dimigrasikan tanpa mengekspos plaintext.
- Permission, audit trail, retensi, dan penghapusan terverifikasi.
- Backup dan pemulihan yang diuji; klasifikasikan data berdasarkan masa kerahasiaan dan risiko harvest-now-decrypt-later.

## Integrasi
VOIN Quantum, Identity, Shield, Cloud, Asset, dan Track.

## Kriteria penerimaan
Uji akses tanpa izin, enkripsi, integritas file, rotasi dan migrasi kunci, backup/restore, retensi, audit log, serta pemulihan bencana berhasil.

## Batas keamanan
File privat tidak boleh dipublikasikan melalui GitHub Pages atau direktori publik. Jangan menyimpan secret atau data pribadi pengguna dalam repository. PQC tidak mengamankan data yang sudah bocor atau endpoint yang telah disusupi.