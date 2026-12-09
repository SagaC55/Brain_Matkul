import { useState } from 'react';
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
} from 'lucide-react';
import type { WorkspaceEntry, WorkspaceFile } from '../types';

interface SidebarTreeProps {
  rootDir: string;
  tree: WorkspaceEntry[];
  activeBoard: string;
  selectedFilePath: string | null;
  pinnedInActiveBoard: string[];
  onSelectBoard: (folderPath: string) => void;
  onSelectFile: (filePath: string) => void;
  onOpenFile: (filePath: string) => void;
  onPickRootDir: () => Promise<string | null>;
  onCreateFolder: (parentPath: string, name: string) => Promise<void>;
  onCreateNote: (folderPath: string, name: string) => Promise<void>;
  onDeleteItem: (itemPath: string) => Promise<void>;
  onPinToBoard: (filePath: string) => Promise<void>;
}

function FileIcon({ kind }: { kind: WorkspaceFile['kind'] }) {
  if (kind === 'note') return <FileText size={14} className="icon-note" />;
  if (kind === 'image') return <FileImage size={14} className="icon-image" />;
  if (kind === 'pdf') return <FileSpreadsheet size={14} className="icon-pdf" />;
  return <File size={14} className="icon-file" />;
}

export function SidebarTree({
  rootDir,
  tree,
  activeBoard,
  selectedFilePath,
  pinnedInActiveBoard,
  onSelectBoard,
  onSelectFile,
  onOpenFile,
  onPickRootDir,
  onCreateFolder,
  onCreateNote,
  onDeleteItem,
  onPinToBoard,
}: SidebarTreeProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pickingFolder, setPickingFolder] = useState(false);

  const toggleExpand = (folderPath: string) => {
    setExpanded((prev) => ({ ...prev, [folderPath]: prev[folderPath] === false }));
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

  const renderEntry = (entry: WorkspaceEntry, depth: number) => {
    if (entry.type === 'folder') {
      const isOpen = expanded[entry.path] !== false;
      const isBoardActive = activeBoard === entry.path;

      return (
        <div key={entry.path}>
          <div
            className={`tree-row ${isBoardActive ? 'is-active' : ''}`}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => {
              onSelectBoard(entry.path);
              toggleExpand(entry.path);
            }}
          >
            {isOpen ? <FolderOpen size={15} className="icon-folder" /> : <Folder size={15} className="icon-folder" />}
            <span className="tree-name">{entry.name}</span>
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

    return (
      <div
        key={entry.path}
        className={`tree-row ${isSelected ? 'is-selected' : ''}`}
        style={{ paddingLeft: `${12 + depth * 14}px` }}
        onClick={() => onSelectFile(entry.path)}
        onDoubleClick={() => onOpenFile(entry.path)}
        title="Klik untuk inspeksi · Klik 2x untuk buka materi"
      >
        <FileIcon kind={entry.kind} />
        <span className="tree-name">{entry.name}</span>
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

      <div className="tree-container">
        <div
          className={`tree-row ${activeBoard === '' ? 'is-active' : ''}`}
          onClick={() => onSelectBoard('')}
        >
          <Globe size={15} className="icon-globe" />
          <span className="tree-name">Semua Materi (Peta Global)</span>
        </div>

        <div className="tree-divider">FOLDER MATA KULIAH</div>
        {tree.length === 0 ? (
          <div className="empty-hint">Belum ada folder atau materi.</div>
        ) : (
          tree.map((entry) => renderEntry(entry, 0))
        )}
      </div>
    </aside>
  );
}
