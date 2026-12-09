import { memo, useMemo, useState } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  FilePlus,
  Globe,
  FileText,
  FileImage,
  FileSpreadsheet,
  File,
  Trash2,
  Pin,
  FolderSearch,
  Pencil,
  Search,
  X,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { PRIORITY_OPTIONS, type PriorityLevel, type WorkspaceEntry, type WorkspaceFile } from '../types';

interface SidebarTreeProps {
  rootDir: string;
  tree: WorkspaceEntry[];
  activeBoard: string;
  selectedFilePath: string | null;
  pinnedInActiveBoard: string[];
  priorities: Record<string, PriorityLevel>;
  onSelectBoard: (folderPath: string) => void;
  onSelectFile: (filePath: string) => void;
  onOpenFile: (filePath: string) => void;
  onPickRootDir: () => Promise<string | null>;
  onCreateFolder: (parentPath: string, name: string) => Promise<void>;
  onCreateNote: (folderPath: string, name: string) => Promise<void>;
  onRenameItem: (oldPath: string, newName: string) => Promise<void>;
  onDeleteItem: (itemPath: string) => Promise<void>;
  onPinToBoard: (filePath: string) => Promise<void>;
}

function filterEntries(entries: WorkspaceEntry[], query: string): WorkspaceEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;

  const result: WorkspaceEntry[] = [];
  for (const entry of entries) {
    if (entry.type === 'folder') {
      const folderMatches = entry.name.toLowerCase().includes(q);
      const filteredChildren = folderMatches ? entry.children : filterEntries(entry.children, q);
      if (folderMatches || filteredChildren.length > 0) {
        result.push({ ...entry, children: filteredChildren });
      }
    } else if (entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q)) {
      result.push(entry);
    }
  }
  return result;
}

function FileIcon({ kind }: { kind: WorkspaceFile['kind'] }) {
  if (kind === 'note') return <FileText size={14} className="icon-note" />;
  if (kind === 'image') return <FileImage size={14} className="icon-image" />;
  if (kind === 'pdf') return <FileSpreadsheet size={14} className="icon-pdf" />;
  return <File size={14} className="icon-file" />;
}

export const SidebarTree = memo(function SidebarTree({
  rootDir,
  tree,
  activeBoard,
  selectedFilePath,
  pinnedInActiveBoard,
  priorities,
  onSelectBoard,
  onSelectFile,
  onOpenFile,
  onPickRootDir,
  onCreateFolder,
  onCreateNote,
  onRenameItem,
  onDeleteItem,
  onPinToBoard,
}: SidebarTreeProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pickingFolder, setPickingFolder] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTree = useMemo(() => filterEntries(tree, searchQuery), [tree, searchQuery]);
  const isSearching = searchQuery.trim().length > 0;

  const toggleExpand = (folderPath: string, currentlyOpen: boolean) => {
    setExpanded((prev) => ({ ...prev, [folderPath]: !currentlyOpen }));
  };

  const handleNewFolder = async () => {
    const name = window.prompt(
      `Nama folder / mata kuliah baru (di dalam "${activeBoard || 'Root'}"):`
    );
    if (name?.trim()) {
      await onCreateFolder(activeBoard, name.trim());
    }
  };

  const handleNewNote = async () => {
    const name = window.prompt(
      `Nama catatan materi baru (di dalam "${activeBoard || 'Root'}"):`,
      'Catatan-Baru.md'
    );
    if (name?.trim()) {
      await onCreateNote(activeBoard, name.trim());
    }
  };

  const handleBrowseFolder = async () => {
    setPickingFolder(true);
    try {
      await onPickRootDir();
    } finally {
      setPickingFolder(false);
    }
  };

  const handleRename = async (itemPath: string, currentName: string) => {
    const nextName = window.prompt('Ubah nama menjadi:', currentName);
    if (nextName?.trim() && nextName.trim() !== currentName) {
      await onRenameItem(itemPath, nextName.trim());
    }
  };

  const renderEntry = (entry: WorkspaceEntry, depth: number) => {
    if (entry.type === 'folder') {
      const defaultOpen = depth === 0;
      const isOpen = isSearching || (expanded[entry.path] ?? defaultOpen);
      const isBoardActive = activeBoard === entry.path;

      return (
        <div key={entry.path}>
          <div
            className={`tree-row ${isBoardActive ? 'is-active' : ''}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            onClick={() => onSelectBoard(entry.path)}
            onDoubleClick={() => toggleExpand(entry.path, isOpen)}
          >
            <button
              type="button"
              className="tree-chevron-btn"
              title={isOpen ? 'Sembunyikan isi folder' : 'Lihat isi folder'}
              aria-label={isOpen ? 'Sembunyikan isi folder' : 'Lihat isi folder'}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(entry.path, isOpen);
              }}
            >
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {isOpen ? <FolderOpen size={15} className="icon-folder" /> : <Folder size={15} className="icon-folder" />}
            <span className="tree-name">{entry.name}</span>
            <button
              type="button"
              className="tree-action-btn"
              title="Ubah nama folder"
              onClick={(e) => {
                e.stopPropagation();
                void handleRename(entry.path, entry.name);
              }}
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              className="tree-action-btn"
              title="Hapus folder"
              onClick={(e) => {
                e.stopPropagation();
                if (window.confirm(`Hapus folder "${entry.name}" beserta isinya?`)) {
                  void onDeleteItem(entry.path);
                }
              }}
            >
              <Trash2 size={12} />
            </button>
          </div>
          {isOpen && entry.children.map((child) => renderEntry(child, depth + 1))}
        </div>
      );
    }

    const isSelected = selectedFilePath === entry.path;
    const isOutsideActiveBoard =
      activeBoard !== '' &&
      entry.path.slice(0, Math.max(0, entry.path.lastIndexOf('/'))) !== activeBoard;
    const isAlreadyPinned = pinnedInActiveBoard.includes(entry.path);
    const filePriority = priorities[entry.path];
    const priorityInfo = filePriority
      ? PRIORITY_OPTIONS.find((p) => p.value === filePriority)
      : undefined;

    return (
      <div
        key={entry.path}
        className={`tree-row ${isSelected ? 'is-selected' : ''}`}
        style={{ paddingLeft: `${28 + depth * 14}px` }}
        onClick={() => onSelectFile(entry.path)}
        onDoubleClick={() => onOpenFile(entry.path)}
        title="Klik untuk inspeksi · Klik 2x untuk buka materi"
      >
        <FileIcon kind={entry.kind} />
        <span className="tree-name">{entry.name}</span>
        {priorityInfo && (
          <span
            className="tree-priority-dot"
            style={{ backgroundColor: priorityInfo.color }}
            title={`Prioritas: ${priorityInfo.label}`}
          />
        )}
        {isOutsideActiveBoard && !isAlreadyPinned && (
          <button
            type="button"
            className="tree-action-btn"
            title="Pin materi ini ke papan yang sedang dibuka"
            onClick={(e) => {
              e.stopPropagation();
              void onPinToBoard(entry.path);
            }}
          >
            <Pin size={12} />
          </button>
        )}
        <button
          type="button"
          className="tree-action-btn"
          title="Ubah nama file"
          onClick={(e) => {
            e.stopPropagation();
            void handleRename(entry.path, entry.name);
          }}
        >
          <Pencil size={12} />
        </button>
        <button
          type="button"
          className="tree-action-btn"
          title="Hapus file"
          onClick={(e) => {
            e.stopPropagation();
            if (window.confirm(`Hapus file "${entry.name}"?`)) {
              void onDeleteItem(entry.path);
            }
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-top-row">
          <div className="brand-title">Benang Workspace</div>
          <button
            type="button"
            className="brand-open-btn"
            disabled={pickingFolder}
            onClick={() => void handleBrowseFolder()}
            title="Open Folder"
            aria-label="Open Folder"
          >
            <FolderSearch size={14} />
          </button>
        </div>
        <div className="brand-path" title={rootDir}>
          {rootDir}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <button type="button" className="tool-btn" onClick={handleNewFolder} title="Buat Folder / Matkul">
          <FolderPlus size={14} /> Folder
        </button>
        <button type="button" className="tool-btn" onClick={handleNewNote} title="Buat Catatan Markdown">
          <FilePlus size={14} /> Catatan
        </button>
      </div>

      <div className="sidebar-search">
        <Search size={13} className="sidebar-search-icon" />
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari file atau folder..."
          className="sidebar-search-input"
        />
        {searchQuery && (
          <button
            type="button"
            className="sidebar-search-clear"
            onClick={() => setSearchQuery('')}
            title="Hapus pencarian"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="tree-container">
        <div
          className={`tree-row ${activeBoard === '' ? 'is-active' : ''}`}
          onClick={() => onSelectBoard('')}
        >
          <Globe size={15} className="icon-globe" />
          <span className="tree-name">Semua Materi (Peta Global)</span>
        </div>

        <div className="tree-divider">FOLDER MATA KULIAH</div>
        {filteredTree.length === 0 ? (
          <div className="empty-hint">
            {isSearching ? 'Tidak ada materi yang cocok.' : 'Belum ada folder atau materi.'}
          </div>
        ) : (
          filteredTree.map((entry) => renderEntry(entry, 0))
        )}
      </div>
    </aside>
  );
});
