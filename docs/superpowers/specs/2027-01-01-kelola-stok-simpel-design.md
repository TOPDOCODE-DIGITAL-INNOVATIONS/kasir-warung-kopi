# Kelola stok lebih simpel (HP & tablet) — disetujui

**Tujuan:** update stok dan opname mudah dilakukan dari HP/tablet, dengan keterangan singkat.
**Bukan tujuan:** mengubah database, RPC, atau aturan perhitungan stok.

1. Daftar produk: di bawah lebar `xl` berupa kartu (2 kolom mulai `sm`), dengan status Aman/Menipis/Habis dan tombol Update Stok. Laptop tetap tabel.
2. Update Stok (satu produk): 4 tombol jenis berketerangan, jumlah dengan −/+, pratinjau "Stok a → b", simpan langsung.
3. Stok Opname: layar penuh di HP, hanya isi sisa fisik, penghitung "n dari N terisi", tinjau lalu simpan. Isian disimpan sementara di perangkat (per cabang).

**Pendekatan:** komponen baru di atas `recordStockCount` yang ada (dipilih) vs. halaman/route baru (lebih banyak kode, tanpa manfaat tambahan).
