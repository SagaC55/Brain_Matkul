import { memo } from 'react';
import { Link2, PanelRightClose, PanelRightOpen, StickyNote } from 'lucide-react';
import { ConnectionInspector } from './ConnectionInspector';
import { ParkingLotPanel } from './ParkingLotPanel';
import type {
  ParkingItem,
  ParkingTag,
  PriorityLevel,
  ThreadLink,
  WorkspaceFile,
} from '../types';

export type RightPanelTab = 'connections' | 'parking';

interface RightPanelProps {
  collapsed: boolean;
  activeTab: RightPanelTab;
  onToggleCollapse: () => void;
  onChangeTab: (tab: RightPanelTab) => void;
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
  onUpdateThread: (
    id: string,
    payload: Partial<Pick<ThreadLink, 'label' | 'color' | 'note'>>
  ) => Promise<void>;
  onDeleteThread: (id: string) => Promise<void>;
  parkingItems: ParkingItem[];
  parkingInitialFile: string | null;
  openParkingCount: number;
  onCreateParking: (payload: { text: string; tag: ParkingTag; filePath?: string }) => Promise<void>;
  onUpdateParking: (
    id: string,
    payload: Partial<Pick<ParkingItem, 'text' | 'tag' | 'done'>>
  ) => Promise<void>;
  onDeleteParking: (id: string) => Promise<void>;
}

export const RightPanel = memo(function RightPanel({
  collapsed,
  activeTab,
  onToggleCollapse,
  onChangeTab,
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
  parkingItems,
  parkingInitialFile,
  openParkingCount,
  onCreateParking,
  onUpdateParking,
  onDeleteParking,
}: RightPanelProps) {
  if (collapsed) {
    return (
      <aside className="inspector-dock" aria-label="Panel kanan terlipat">
        <button
          type="button"
          className="dock-btn"
          title="Buka panel kanan"
          onClick={onToggleCollapse}
        >
          <PanelRightOpen size={16} />
        </button>
        <button
          type="button"
          className={`dock-btn ${activeTab === 'connections' ? 'is-active' : ''}`}
          title="Buka Radar Koneksi"
          onClick={() => {
            onChangeTab('connections');
            onToggleCollapse();
          }}
        >
          <Link2 size={16} />
        </button>
        <button
          type="button"
          className={`dock-btn ${activeTab === 'parking' ? 'is-active' : ''}`}
          title="Buka Daftar Parkir"
          onClick={() => {
            onChangeTab('parking');
            onToggleCollapse();
          }}
        >
          <StickyNote size={16} />
          {openParkingCount > 0 && <span className="dock-badge">{openParkingCount}</span>}
        </button>
      </aside>
    );
  }

  return (
    <aside className="inspector">
      <div className="inspector-tabs-bar">
        <div className="inspector-tabs">
          <button
            type="button"
            className={`inspector-tab-btn ${activeTab === 'connections' ? 'is-active' : ''}`}
            onClick={() => onChangeTab('connections')}
          >
            <Link2 size={14} /> Koneksi
          </button>
          <button
            type="button"
            className={`inspector-tab-btn ${activeTab === 'parking' ? 'is-active' : ''}`}
            onClick={() => onChangeTab('parking')}
          >
            <StickyNote size={14} /> Parkir ({openParkingCount})
          </button>
        </div>
        <button
          type="button"
          className="inspector-collapse-btn"
          title="Pinggirkan panel kanan"
          aria-label="Pinggirkan panel kanan"
          onClick={onToggleCollapse}
        >
          <PanelRightClose size={15} />
        </button>
      </div>

      {activeTab === 'connections' ? (
        <ConnectionInspector
          allFiles={allFiles}
          selectedFile={selectedFile}
          selectedPriority={selectedPriority}
          selectedThread={selectedThread}
          threads={threads}
          onSelectFile={onSelectFile}
          onOpenFile={onOpenFile}
          onChangePriority={onChangePriority}
          onParkSelected={onParkSelected}
          onCreateThread={onCreateThread}
          onUpdateThread={onUpdateThread}
          onDeleteThread={onDeleteThread}
        />
      ) : (
        <ParkingLotPanel
          items={parkingItems}
          initialFilePath={parkingInitialFile}
          onSelectFile={onSelectFile}
          onCreateItem={onCreateParking}
          onUpdateItem={onUpdateParking}
          onDeleteItem={onDeleteParking}
        />
      )}
    </aside>
  );
});
