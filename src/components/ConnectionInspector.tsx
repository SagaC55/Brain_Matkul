import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowLeft, Link2, Trash2, BookOpen, Plus, StickyNote } from 'lucide-react';
import {
  PRIORITY_OPTIONS,
  THREAD_COLORS,
  type PriorityLevel,
  type ThreadLink,
  type WorkspaceFile,
} from '../types';

interface ConnectionInspectorProps {
  allFiles: WorkspaceFile[];
  selectedFile: WorkspaceFile | null;
  selectedPriority: PriorityLevel | null;
  selectedThread: ThreadLink | null;
  threads: ThreadLink[];
  onSelectFile: (filePath: string) => void;
  onOpenFile: (filePath: string) => void;
  onChangePriority: (filePath: string, priority: PriorityLevel | null) => Promise<void>;
  onParkSelected: (filePath: string) => void;
  onCreateThread: (payload: {
    sourcePath: string;
    targetPath: string;
    label: string;
    color: string;
    note?: string;
  }) => Promise<void>;
  onUpdateThread: (id: string, payload: Partial<Pick<ThreadLink, 'label' | 'color' | 'note'>>) => Promise<void>;
  onDeleteThread: (id: string) => Promise<void>;
}

function shortName(filePath: string) {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? filePath : filePath.slice(idx + 1);
}

function folderOf(filePath: string) {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? 'Root' : filePath.slice(0, idx);
}

export function ConnectionInspector({
  allFiles,
  selectedFile,
  selectedPriority,
  selectedThread,
  threads,
  onSelectFile,
  onOpenFile,
  onChangePriority,
  onParkSelected,
  onCreateThread,
  onUpdateThread,
  onDeleteThread,
}: ConnectionInspectorProps) {
  const [targetPath, setTargetPath] = useState('');
  const [newLabel, setNewLabel] = useState('Terhubung ke');
  const [newColor, setNewColor] = useState<string>(THREAD_COLORS[1].value);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setDraftLabel(selectedThread?.label ?? '');
    setDraftNote(selectedThread?.note ?? '');
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [selectedThread?.id]);

  const scheduleThreadPatch = (threadId: string, patch: Partial<Pick<ThreadLink, 'label' | 'note'>>) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void onUpdateThread(threadId, patch);
    }, 350);
  };

  const flushThreadPatch = (threadId: string, patch: Partial<Pick<ThreadLink, 'label' | 'note'>>) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
      void onUpdateThread(threadId, patch);
    }
  };

  if (selectedThread) {
    return (
      <aside className="inspector">
        <div className="inspector-header">
          <Link2 size={16} /> Detail Benang Penghubung
        </div>

        <div className="inspector-section">
          <div className="thread-endpoints">
            <button type="button" className="endpoint-chip" onClick={() => onSelectFile(selectedThread.sourcePath)}>
              <span className="endpoint-folder">{folderOf(selectedThread.sourcePath)}</span>
              <strong>{shortName(selectedThread.sourcePath)}</strong>
            </button>
            <div className="endpoint-arrow">↓</div>
            <button type="button" className="endpoint-chip" onClick={() => onSelectFile(selectedThread.targetPath)}>
              <span className="endpoint-folder">{folderOf(selectedThread.targetPath)}</span>
              <strong>{shortName(selectedThread.targetPath)}</strong>
            </button>
          </div>
        </div>

        <div className="inspector-section">
          <label className="field-label">Label Hubungan</label>
          <input
            className="input-sm"
            value={draftLabel}
            onChange={(e) => {
              const val = e.target.value;
              setDraftLabel(val);
              scheduleThreadPatch(selectedThread.id, { label: val, note: draftNote });
            }}
            onBlur={() => flushThreadPatch(selectedThread.id, { label: draftLabel, note: draftNote })}
          />

          <label className="field-label">Warna Benang</label>
          <div className="color-row">
            {THREAD_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`color-dot ${selectedThread.color === c.value ? 'is-active' : ''}`}
                style={{ backgroundColor: c.value }}
                title={c.name}
                onClick={() => void onUpdateThread(selectedThread.id, { color: c.value })}
              />
            ))}
          </div>

          <label className="field-label">Catatan Alasan Terhubung</label>
          <textarea
            className="textarea-sm"
            rows={4}
            placeholder="Kenapa kedua materi ini nyambung?"
            value={draftNote}
            onChange={(e) => {
              const val = e.target.value;
              setDraftNote(val);
              scheduleThreadPatch(selectedThread.id, { label: draftLabel, note: val });
            }}
            onBlur={() => flushThreadPatch(selectedThread.id, { label: draftLabel, note: draftNote })}
          />

          <button
            type="button"
            className="btn-danger-sm"
            onClick={() => void onDeleteThread(selectedThread.id)}
          >
            <Trash2 size={14} /> Putus Benang Ini
          </button>
        </div>
      </aside>
    );
  }

  if (!selectedFile) {
    return (
      <aside className="inspector">
        <div className="inspector-header">
          <Link2 size={16} /> Radar Koneksi
        </div>
        <div className="inspector-empty">
          <p>Pilih salah satu node materi atau benang di kanvas untuk melihat sambungannya.</p>
          <p className="muted-tip">
            Tips: Tarik titik kanan node ke titik kiri node lain untuk menarik benang penghubung.
          </p>
        </div>
      </aside>
    );
  }

  const outgoing = threads.filter((t) => t.sourcePath === selectedFile.path);
  const incoming = threads.filter((t) => t.targetPath === selectedFile.path);
  const candidates = allFiles.filter((f) => f.path !== selectedFile.path);

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPath) return;
    await onCreateThread({
      sourcePath: selectedFile.path,
      targetPath,
      label: newLabel.trim() || 'Terhubung',
      color: newColor,
    });
    setTargetPath('');
  };

  return (
    <aside className="inspector">
      <div className="inspector-header">
        <Link2 size={16} /> Radar Koneksi
      </div>

      <div className="inspector-section">
        <div className="selected-file-folder">{folderOf(selectedFile.path)}</div>
        <div className="selected-file-name">{selectedFile.name}</div>
        <div className="inspector-btn-row">
          <button
            type="button"
            className="btn-primary-sm flex-1"
            onClick={() => onOpenFile(selectedFile.path)}
          >
            <BookOpen size={14} /> Buka / Edit
          </button>
          <button
            type="button"
            className="tool-btn"
            title="Catat pertanyaan/ide tentang materi ini di Daftar Parkir"
            onClick={() => onParkSelected(selectedFile.path)}
          >
            <StickyNote size={14} /> Parkir
          </button>
        </div>
      </div>

      <div className="inspector-section">
        <div className="section-title">Kategori Prioritas</div>
        <div className="priority-grid">
          <button
            type="button"
            className={`priority-pill ${selectedPriority === null ? 'is-active' : ''}`}
            onClick={() => void onChangePriority(selectedFile.path, null)}
          >
            Belum
          </button>
          {PRIORITY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`priority-pill ${selectedPriority === opt.value ? 'is-active' : ''}`}
              style={
                selectedPriority === opt.value
                  ? { borderColor: opt.color, color: '#ffffff', backgroundColor: `${opt.color}26` }
                  : undefined
              }
              title={opt.description}
              onClick={() => void onChangePriority(selectedFile.path, opt.value)}
            >
              <span className="priority-dot" style={{ backgroundColor: opt.color }} />
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="inspector-section">
        <div className="section-title">
          <ArrowRight size={14} /> Terhubung ke ({outgoing.length})
        </div>
        {outgoing.length === 0 ? (
          <div className="empty-hint">Belum menyambung ke materi lain.</div>
        ) : (
          <div className="connection-list">
            {outgoing.map((t) => (
              <div key={t.id} className="connection-item">
                <span className="connection-dot" style={{ backgroundColor: t.color }} />
                <div className="connection-info" onClick={() => onSelectFile(t.targetPath)}>
                  <div className="connection-title">{shortName(t.targetPath)}</div>
                  <div className="connection-meta">
                    {folderOf(t.targetPath)} · <em>{t.label}</em>
                  </div>
                </div>
                <button
                  type="button"
                  className="tree-action-btn"
                  title="Putus benang"
                  onClick={() => void onDeleteThread(t.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="inspector-section">
        <div className="section-title">
          <ArrowLeft size={14} /> Berasal dari ({incoming.length})
        </div>
        {incoming.length === 0 ? (
          <div className="empty-hint">Belum ada materi yang mengarah ke sini.</div>
        ) : (
          <div className="connection-list">
            {incoming.map((t) => (
              <div key={t.id} className="connection-item">
                <span className="connection-dot" style={{ backgroundColor: t.color }} />
                <div className="connection-info" onClick={() => onSelectFile(t.sourcePath)}>
                  <div className="connection-title">{shortName(t.sourcePath)}</div>
                  <div className="connection-meta">
                    {folderOf(t.sourcePath)} · <em>{t.label}</em>
                  </div>
                </div>
                <button
                  type="button"
                  className="tree-action-btn"
                  title="Putus benang"
                  onClick={() => void onDeleteThread(t.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="inspector-section">
        <div className="section-title">
          <Plus size={14} /> Sambungkan ke Materi Lain
        </div>
        <form onSubmit={handleQuickConnect} className="quick-connect-form">
          <select
            className="input-sm"
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
          >
            <option value="">Pilih materi tujuan (boleh beda matkul)...</option>
            {candidates.map((f) => (
              <option key={f.path} value={f.path}>
                [{folderOf(f.path)}] {f.name}
              </option>
            ))}
          </select>
          <input
            className="input-sm"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Label sambungan..."
          />
          <div className="color-row">
            {THREAD_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`color-dot ${newColor === c.value ? 'is-active' : ''}`}
                style={{ backgroundColor: c.value }}
                title={c.name}
                onClick={() => {
                  setNewColor(c.value);
                  setNewLabel(c.defaultLabel);
                }}
              />
            ))}
          </div>
          <button type="submit" className="btn-primary-sm full-width" disabled={!targetPath}>
            Tarik Benang
          </button>
        </form>
      </div>
    </aside>
  );
}
