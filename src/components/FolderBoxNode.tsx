import { memo } from 'react';
import { type Node, type NodeProps } from '@xyflow/react';
import { FolderOpen, Minimize2 } from 'lucide-react';

export interface FolderBoxNodeData extends Record<string, unknown> {
  folderPath: string;
  name: string;
  itemCount: number;
  depth: number;
  descendantNodeIds: string[];
  onCollapse: (folderPath: string) => void;
}

export type FolderBoxFlowNode = Node<FolderBoxNodeData, 'folderBox'>;

export const FolderBoxNode = memo(function FolderBoxNode({
  data,
}: NodeProps<FolderBoxFlowNode>) {
  return (
    <div className={`folder-box-node depth-${Math.min(data.depth, 3)}`}>
      <div
        className="folder-box-header"
        title={`Folder: ${data.folderPath}\nSeret untuk geser seluruh isi · Klik 2x atau tekan Bungkus untuk meringkas`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          data.onCollapse(data.folderPath);
        }}
      >
        <FolderOpen size={13} className="icon-folder" />
        <span className="folder-box-title">{data.name}</span>
        <span className="folder-box-count">{data.itemCount}</span>
        <button
          type="button"
          className="folder-box-collapse-btn"
          title="Bungkus kembali menjadi 1 node folder"
          onClick={(e) => {
            e.stopPropagation();
            data.onCollapse(data.folderPath);
          }}
        >
          <Minimize2 size={11} />
          <span>Bungkus</span>
        </button>
      </div>
    </div>
  );
});
