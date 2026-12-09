# Benang Workspace

Aplikasi web lokal untuk memetakan materi kuliah dan catatan dari folder komputer dalam bentuk kanvas node bulatan bercahaya yang saling terhubung dengan benang relasi.

## Fitur Utama

- **Kanvas Node Bulatan Bercahaya**: Setiap file tampil sebagai bulatan bercahaya dengan nama file di atasnya dan warna berbeda sesuai jenis file (`note`, `image`, `pdf`, `file`).
- **Benang Penghubung Antar Materi**: Hubungkan node dengan menarik garis antar-handle atau lewat panel inspektor di sisi kanan, lengkap dengan pilihan warna, label, dan catatan relasi (*Prasyarat*, *Penerapan*, *Lanjutan*, *Referensi*, *Bandingkan*).
- **Open Folder Fleksibel**: Klik ikon folder di kanan atas header sidebar untuk memilih folder workspace mana saja di luar folder proyek melalui dialog pemilih folder sistem.
- **Sinkronisasi Real-time**: Perubahan file atau folder dari File Explorer (tambah, ubah nama, hapus) langsung terdeteksi server melalui `fs.watch` dan diperbarui otomatis di aplikasi lewat Server-Sent Events (`/api/workspace/events`).
- **Papan per Folder & Pin Materi**: Filter kanvas per folder mata kuliah atau lihat **Semua Materi (Peta Global)**, serta pin materi dari folder lain ke papan aktif.
- **Pemuatan Node Bertahap**: Kanvas memuat 20 node di awal dengan tombol **`+20 Node`**, **`Semua`**, dan **`Ringkas`** di topbar agar tetap ringan pada folder berisi banyak file.
- **Preview & Editor Bawaan**: Klik dua kali node atau file di sidebar untuk mengedit catatan teks/Markdown maupun melihat pratinjau gambar dan PDF langsung di aplikasi.

## Prasyarat

- **Node.js** (disarankan v18+) dan **npm**

## Cara Menjalankan

1. Pasang dependensi:

   ```bash
   npm install
   ```

2. Jalankan server lokal dan aplikasi frontend secara bersamaan:

   ```bash
   npm run dev
   ```

3. Buka browser ke alamat yang ditampilkan Vite (bawaan `http://localhost:5173`).

### Skrip yang Tersedia

| Perintah | Keterangan |
| --- | --- |
| `npm run dev` | Menjalankan backend (`server/index.mjs`) dan Vite secara bersamaan |
| `npm run dev:server` | Menjalankan server API lokal saja (`http://127.0.0.1:4173`) |
| `npm run dev:client` | Menjalankan Vite dev server saja (memproksi `/api` ke port `4173`) |
| `npm run build` | Membangun bundle produksi ke folder `dist/` |
| `npm run preview` | Menjalankan pratinjau hasil build `dist/` |

## Konfigurasi Folder Workspace

- Secara default, bila belum memilih folder lain, server membuat contoh materi awal di `workspace-data/`.
- Folder yang dipilih lewat **Open Folder** disimpan di `~/.benang-workspace/config.json` (dan juga mendukung `workspace.config.json`).
- Posisi node, pin, dan benang penghubung disimpan di file `.benang-meta.json` di dalam masing-masing folder workspace agar tetap portabel.
- Anda juga dapat menentukan folder workspace saat menjalankan server lewat environment variable atau argumen CLI:

  ```bash
  # Environment variable (PowerShell)
  $env:BENANG_WORKSPACE_DIR="D:\Kuliah\Semester3"; npm run dev:server

  # Argumen CLI
  node server/index.mjs --workspace "D:\Kuliah\Semester3"
  ```

## Struktur Proyek

```text
benang-workspace/
├── server/
│   └── index.mjs              # Server HTTP lokal, API file/meta, pemilih folder OS, & SSE watcher
├── src/
│   ├── components/
│   │   ├── ConnectionInspector.tsx
│   │   ├── MaterialNode.tsx
│   │   ├── MaterialViewerModal.tsx
│   │   └── SidebarTree.tsx
│   ├── App.tsx
│   ├── api.ts
│   ├── main.tsx
│   ├── styles.css
│   └── types.ts
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Teknologi

- **Frontend**: React 19, TypeScript, Vite, `@xyflow/react`, `lucide-react`
- **Backend**: Node.js (`node:http`, `node:fs`, SSE)
