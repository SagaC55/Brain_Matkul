import { useEffect, useState, type ReactNode } from 'react';
import { Save, X, FileText, ExternalLink, Eye, Pencil } from 'lucide-react';
import { api } from '../api';
import type { WorkspaceFile } from '../types';

interface MaterialViewerModalProps {
  file: WorkspaceFile;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[')) {
      const sep = token.indexOf('](');
      const label = token.slice(1, sep);
      const href = token.slice(sep + 2, -1);
      const safeHref = /^https?:\/\//i.test(href) ? href : '#';
      nodes.push(
        <a key={key++} href={safeHref} target="_blank" rel="noreferrer">
          {label}
        </a>
      );
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function MarkdownPreview({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={key++} className="md-code-block">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push(<hr key={key++} />);
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const children = renderInlineMarkdown(heading[2]);
      if (level === 1) blocks.push(<h1 key={key++}>{children}</h1>);
      else if (level === 2) blocks.push(<h2 key={key++}>{children}</h2>);
      else if (level === 3) blocks.push(<h3 key={key++}>{children}</h3>);
      else blocks.push(<h4 key={key++}>{children}</h4>);
      i += 1;
      continue;
    }

    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(<blockquote key={key++}>{renderInlineMarkdown(quoteLines.join(' '))}</blockquote>);
      continue;
    }

    if (/^[-*+]\s+/.test(line.trim())) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(<li key={items.length}>{renderInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>);
        i += 1;
      }
      blocks.push(<ul key={key++}>{items}</ul>);
      continue;
    }

    if (/^\d+\.\s+/.test(line.trim())) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(<li key={items.length}>{renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>);
        i += 1;
      }
      blocks.push(<ol key={key++}>{items}</ol>);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(<p key={key++}>{renderInlineMarkdown(paraLines.join(' '))}</p>);
  }

  return <div className="markdown-preview">{blocks}</div>;
}

export function MaterialViewerModal({ file, onClose, onSaved }: MaterialViewerModalProps) {
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>(file.ext === '.md' ? 'preview' : 'edit');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSavedFlag(false);
    setViewMode(file.ext === '.md' ? 'preview' : 'edit');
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
  }, [file.path, file.ext]);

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
              <>
                {file.ext === '.md' && (
                  <div className="mode-toggle">
                    <button
                      type="button"
                      className={`mode-toggle-btn ${viewMode === 'preview' ? 'is-active' : ''}`}
                      onClick={() => setViewMode('preview')}
                    >
                      <Eye size={13} /> Preview
                    </button>
                    <button
                      type="button"
                      className={`mode-toggle-btn ${viewMode === 'edit' ? 'is-active' : ''}`}
                      onClick={() => setViewMode('edit')}
                    >
                      <Pencil size={13} /> Edit
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={handleSave}
                  disabled={saving}
                >
                  <Save size={14} /> {saving ? 'Menyimpan...' : savedFlag ? 'Tersimpan' : 'Simpan'}
                </button>
              </>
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
            viewMode === 'preview' && file.ext === '.md' ? (
              <MarkdownPreview content={content} />
            ) : (
              <textarea
                className="note-editor"
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setSavedFlag(false);
                }}
                placeholder="Tulis ringkasan materi kuliah di sini..."
              />
            )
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
