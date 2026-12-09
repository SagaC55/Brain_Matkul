import { useEffect, useState } from 'react';
import { Save, X, FileText, ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { WorkspaceFile } from '../types';

interface MaterialViewerModalProps {
  file: WorkspaceFile;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function MaterialViewerModal({ file, onClose, onSaved }: MaterialViewerModalProps) {
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSavedFlag(false);
    api
      .getFile(file.path)
      .then((res) => {
        if (active && res.content !== null) {
          setContent(res.content);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [file.path]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.saveNote({ path: file.path, content });
      setSavedFlag(true);
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const rawUrl = `/api/raw?path=${encodeURIComponent(file.path)}`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <FileText size={18} />
            <div>
              <div className="modal-title">{file.name}</div>
              <div className="modal-subtitle">{file.path}</div>
            </div>
          </div>
          <div className="modal-actions">
            {file.kind === 'note' ? (
              <button
                type="button"
                className="btn-primary-sm"
                onClick={handleSave}
                disabled={saving}
              >
                <Save size={14} /> {saving ? 'Menyimpan...' : savedFlag ? 'Tersimpan' : 'Simpan'}
              </button>
            ) : (
              <a className="btn-primary-sm" href={rawUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Buka Tab Penuh
              </a>
            )}
            <button type="button" className="icon-btn" onClick={onClose} title="Tutup">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {loading ? (
            <div className="modal-loading">Memuat materi...</div>
          ) : file.kind === 'note' ? (
            <textarea
              className="note-editor"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                setSavedFlag(false);
              }}
              placeholder="Tulis ringkasan materi kuliah di sini..."
            />
          ) : file.kind === 'image' ? (
            <div className="media-preview">
              <img src={rawUrl} alt={file.name} />
            </div>
          ) : file.kind === 'pdf' ? (
            <iframe className="pdf-preview" src={rawUrl} title={file.name} />
          ) : (
            <div className="modal-loading">
              Preview langsung belum tersedia untuk tipe file <code>{file.ext || 'ini'}</code>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
