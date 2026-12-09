import { useState } from 'react';
import { Check, Plus, StickyNote, Trash2, X, Link2 } from 'lucide-react';
import { PARKING_TAGS, type ParkingItem, type ParkingTag } from '../types';

interface ParkingLotModalProps {
  items: ParkingItem[];
  initialFilePath?: string | null;
  onClose: () => void;
  onSelectFile: (filePath: string) => void;
  onCreateItem: (payload: { text: string; tag: ParkingTag; filePath?: string }) => Promise<void>;
  onUpdateItem: (
    id: string,
    payload: Partial<Pick<ParkingItem, 'text' | 'tag' | 'done'>>
  ) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
}

function shortName(filePath: string) {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? filePath : filePath.slice(idx + 1);
}

export function ParkingLotModal({
  items,
  initialFilePath,
  onClose,
  onSelectFile,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
}: ParkingLotModalProps) {
  const [text, setText] = useState('');
  const [tag, setTag] = useState<ParkingTag>('penasaran');
  const [linkToFile, setLinkToFile] = useState(Boolean(initialFilePath));
  const [statusFilter, setStatusFilter] = useState<'open' | 'done' | 'all'>('open');
  const [submitting, setSubmitting] = useState(false);

  const openCount = items.filter((i) => !i.done).length;
  const doneCount = items.length - openCount;

  const filteredItems = items.filter((item) => {
    if (statusFilter === 'open') return !item.done;
    if (statusFilter === 'done') return item.done;
    return true;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;
    setSubmitting(true);
    try {
      await onCreateItem({
        text: cleaned,
        tag,
        filePath: linkToFile && initialFilePath ? initialFilePath : undefined,
      });
      setText('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="parking-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <StickyNote size={18} className="icon-folder" />
            <div>
              <div className="modal-title">Daftar Parkir (Parking Lot)</div>
              <div className="modal-subtitle">
                Simpan konsep lama, rasa penasaran, atau ide tambahan untuk dicek nanti
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Tutup">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="parking-form">
          <textarea
            className="textarea-sm"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Tulis pertanyaan, konsep lama yang perlu diulang, atau ide fitur tambahan..."
          />
          <div className="parking-form-footer">
            <div className="parking-tag-row">
              {PARKING_TAGS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className={`priority-pill ${tag === t.value ? 'is-active' : ''}`}
                  style={
                    tag === t.value
                      ? { borderColor: t.color, color: '#ffffff', backgroundColor: `${t.color}26` }
                      : undefined
                  }
                  onClick={() => setTag(t.value)}
                >
                  <span className="priority-dot" style={{ backgroundColor: t.color }} />
                  {t.label}
                </button>
              ))}
            </div>
            <button type="submit" className="btn-primary-sm" disabled={submitting || !text.trim()}>
              <Plus size={14} /> Parkirkan
            </button>
          </div>
          {initialFilePath && (
            <label className="parking-link-check">
              <input
                type="checkbox"
                checked={linkToFile}
                onChange={(e) => setLinkToFile(e.target.checked)}
              />
              <span>
                Tautkan ke materi: <strong>{shortName(initialFilePath)}</strong>
              </span>
            </label>
          )}
        </form>

        <div className="parking-filter-bar">
          <button
            type="button"
            className={`mini-pill-btn ${statusFilter === 'open' ? '' : 'is-muted'}`}
            onClick={() => setStatusFilter('open')}
          >
            Belum Dicek ({openCount})
          </button>
          <button
            type="button"
            className={`mini-pill-btn ${statusFilter === 'done' ? '' : 'is-muted'}`}
            onClick={() => setStatusFilter('done')}
          >
            Selesai ({doneCount})
          </button>
          <button
            type="button"
            className={`mini-pill-btn ${statusFilter === 'all' ? '' : 'is-muted'}`}
            onClick={() => setStatusFilter('all')}
          >
            Semua ({items.length})
          </button>
        </div>

        <div className="parking-list">
          {filteredItems.length === 0 ? (
            <div className="parking-empty">
              {statusFilter === 'open'
                ? 'Daftar parkir kosong. Semua catatan sudah dicek atau belum ada yang diparkirkan.'
                : 'Belum ada catatan pada filter ini.'}
            </div>
          ) : (
            filteredItems.map((item) => {
              const tagInfo = PARKING_TAGS.find((t) => t.value === item.tag) || PARKING_TAGS[1];
              return (
                <div key={item.id} className={`parking-item ${item.done ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className={`parking-check-btn ${item.done ? 'is-checked' : ''}`}
                    title={item.done ? 'Tandai belum dicek' : 'Tandai selesai dicek'}
                    onClick={() => void onUpdateItem(item.id, { done: !item.done })}
                  >
                    {item.done && <Check size={12} />}
                  </button>
                  <div className="parking-item-body">
                    <div className="parking-item-text">{item.text}</div>
                    <div className="parking-item-meta">
                      <span
                        className="parking-tag-badge"
                        style={{
                          color: tagInfo.color,
                          borderColor: `${tagInfo.color}55`,
                          backgroundColor: `${tagInfo.color}1a`,
                        }}
                      >
                        {tagInfo.label}
                      </span>
                      {item.filePath && (
                        <button
                          type="button"
                          className="parking-file-chip"
                          title={`Fokus ke ${item.filePath}`}
                          onClick={() => {
                            onSelectFile(item.filePath!);
                            onClose();
                          }}
                        >
                          <Link2 size={11} />
                          {shortName(item.filePath)}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tree-action-btn"
                    title="Hapus dari daftar parkir"
                    onClick={() => void onDeleteItem(item.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
