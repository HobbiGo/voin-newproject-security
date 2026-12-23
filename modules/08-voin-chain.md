# 08 — VOIN Chain

**Status:** Blueprint / implementasi jaringan harus diverifikasi terpisah.

## Tujuan
Menjadi lapisan blockchain untuk pencatatan transaksi dan eksekusi aturan on-chain VOIN.

## Ruang lingkup
- Dokumentasi arsitektur jaringan, konsensus, node, dan chain ID.
- Transaction lifecycle, nonce, fee, finality, dan event indexing.
- Wallet/key integration melalui komponen aman.
- Smart contract lifecycle: review, test, audit, dan upgrade policy.
- Monitoring node dan rekonsiliasi data chain.

## Integrasi
VOIN Quantum, Shield, Oracle, Asset, Pay, dan Governance.

## Kriteria penerimaan
Node dan endpoint terverifikasi, testnet reproducible, transaksi dapat diverifikasi di explorer, dan kontrak melewati audit sebelum produksi.

## Batas keamanan
Dashboard atau simulasi tidak boleh disebut transaksi on-chain. Jangan menanam private key di kode atau workflow.
