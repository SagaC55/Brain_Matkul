export type FileKind = 'note' | 'image' | 'pdf' | 'file';

export interface WorkspaceFolder {
  type: 'folder';
  name: string;
  path: string;
  children: WorkspaceEntry[];
}

export interface WorkspaceFile {
  type: 'file';
  name: string;
  path: string;
  kind: FileKind;
  ext: string;
  size: number;
  updatedAt: string;
}

export type WorkspaceEntry = WorkspaceFolder | WorkspaceFile;

export interface ThreadLink {
  id: string;
  sourcePath: string;
  targetPath: string;
  label: string;
  color: string;
  note: string;
  createdAt: string;
}

export type PriorityLevel = 'must' | 'should' | 'nice';
export type ParkingTag = 'konsep' | 'penasaran' | 'ide';

export interface ParkingItem {
  id: string;
  text: string;
  tag: ParkingTag;
  filePath?: string;
  done: boolean;
  createdAt: string;
}

export interface WorkspaceMeta {
  positions: Record<string, Record<string, { x: number; y: number }>>;
  pinned: Record<string, string[]>;
  threads: ThreadLink[];
  priorities: Record<string, PriorityLevel>;
  parkingLot: ParkingItem[];
}

export interface WorkspacePayload {
  rootDir: string;
  isExternal: boolean;
  recentRoots: string[];
  tree: WorkspaceEntry[];
  meta: WorkspaceMeta;
}

export const PRIORITY_OPTIONS: ReadonlyArray<{
  value: PriorityLevel;
  label: string;
  shortLabel: string;
  color: string;
  description: string;
}> = [
  {
    value: 'must',
    label: 'Must Know',
    shortLabel: 'Must',
    color: '#ef4444',
    description: 'Wajib dikuasai untuk tugas / ujian',
  },
  {
    value: 'should',
    label: 'Should Know',
    shortLabel: 'Should',
    color: '#f59e0b',
    description: 'Penting dipahami bila ada waktu',
  },
  {
    value: 'nice',
    label: 'Nice to Know',
    shortLabel: 'Nice',
    color: '#38bdf8',
    description: 'Opsional, bisa disisihkan saat mepet',
  },
];

export const PARKING_TAGS: ReadonlyArray<{
  value: ParkingTag;
  label: string;
  color: string;
}> = [
  { value: 'konsep', label: 'Konsep Lama', color: '#f59e0b' },
  { value: 'penasaran', label: 'Rasa Penasaran', color: '#a855f7' },
  { value: 'ide', label: 'Ide Tambahan', color: '#10b981' },
];

export const THREAD_COLORS = [
  { name: 'Prasyarat (Merah)', value: '#ef4444', defaultLabel: 'Prasyarat' },
  { name: 'Penerapan (Biru)', value: '#3b82f6', defaultLabel: 'Penerapan' },
  { name: 'Lanjutan (Hijau)', value: '#10b981', defaultLabel: 'Lanjutan' },
  { name: 'Referensi (Ungu)', value: '#8b5cf6', defaultLabel: 'Referensi' },
  { name: 'Perbandingan (Kuning)', value: '#f59e0b', defaultLabel: 'Bandingkan' },
] as const;
