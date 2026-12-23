# 01 — VOIN Quantum

**Status:** Blueprint / belum diimplementasikan.

## Tujuan
Menyiapkan migrasi kriptografi pascakuantum untuk melindungi komunikasi dan tanda tangan digital VOIN dari risiko komputasi kuantum di masa depan.

## Ruang lingkup
- Inventarisasi algoritma, sertifikat, kunci, dan protokol yang digunakan.
- Rancang penggunaan standar pascakuantum terpilih, misalnya ML-KEM untuk pembentukan kunci dan ML-DSA untuk tanda tangan, setelah evaluasi kompatibilitas.
- Dukungan crypto-agility agar algoritma dapat diganti tanpa membangun ulang seluruh sistem.
- Uji interoperabilitas, performa, rotasi, backup, dan pemulihan kunci.

## Integrasi
VOIN Shield, Identity, Vault, Chain, dan Connect.

## Kriteria penerimaan
Dokumen ancaman, keputusan algoritma, prototipe interoperabel, hasil uji, rencana migrasi, dan tinjauan kriptografi independen tersedia.

## Batas keamanan
Jangan menyebut VOIN quantum-resistant sebelum implementasi dan audit selesai. Jangan membuat atau menyimpan private key di repository.
