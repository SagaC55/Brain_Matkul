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

export interface WorkspaceMeta {
  positions: Record<string, Record<string, { x: number; y: number }>>;
  pinned: Record<string, string[]>;
  threads: ThreadLink[];
}

export interface WorkspacePayload {
  rootDir: string;
  isExternal: boolean;
  recentRoots: string[];
  tree: WorkspaceEntry[];
  meta: WorkspaceMeta;
}

export const THREAD_COLORS = [
  { name: 'Prasyarat (Merah)', value: '#ef4444', defaultLabel: 'Prasyarat' },
  { name: 'Penerapan (Biru)', value: '#3b82f6', defaultLabel: 'Penerapan' },
  { name: 'Lanjutan (Hijau)', value: '#10b981', defaultLabel: 'Lanjutan' },
  { name: 'Referensi (Ungu)', value: '#8b5cf6', defaultLabel: 'Referensi' },
  { name: 'Perbandingan (Kuning)', value: '#f59e0b', defaultLabel: 'Bandingkan' },
] as const;
