# Kelola Stok Simpel — Implementation Plan

> Eksekusi: langsung di sesi ini (superpowers:executing-plans). Tanpa commit otomatis.

**Goal:** update stok & opname nyaman di HP/tablet. **Spec:** ../specs/2027-01-01-kelola-stok-simpel-design.md
**Global:** database/RPC tidak berubah; tetap lewat `recordStockCount`.

1. `products/domain.ts` + tes: `normalizeQuantity(input): string`, `stepQuantity(value, delta): string`, `stockStatus(stock, min)`, `restoreCounts(json, products): Record<string,string>`.
2. `products/StockUpdateModal.tsx` (baru, satu produk) dan `StockCountModal.tsx` (ditulis ulang, opname); `AdminModal` mendapat `fullOnMobile`.
3. `ProductsClient.tsx`: kartu di bawah `xl`, tabel di `xl` ke atas.
4. Verifikasi: `node --test`, `tsc`, `eslint`, `next build`.

**Review focus:** "1.500" tidak boleh terbaca 1,5; draf lama tidak menimpa stok yang sudah berubah; 0 ≠ kosong.
