import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Folder } from 'lucide-react';

export interface FolderGroupNodeData extends Record<string, unknown> {
  folderPath: string;
  name: string;
  childCount: number;
  subfolderCount: number;
}

export type FolderGroupFlowNode = Node<FolderGroupNodeData, 'folderGroup'>;

export const FolderGroupNode = memo(function FolderGroupNode({
  data,
  selected,
}: NodeProps<FolderGroupFlowNode>) {
  const countText =
    data.subfolderCount > 0
      ? `${data.childCount} item`
      : `${data.childCount} file`;

  return (
    <div
      className={`folder-orb-node ${selected ? 'is-selected' : ''}`}
      title={`Folder: ${data.folderPath}\nBerisi ${countText}\nKlik dua kali untuk membuka isi folder`}
    >
      <div className="material-orb-label folder-orb-label" title={data.folderPath}>
        <span className="material-orb-name">{data.name}</span>
        <span className="folder-orb-count">{data.childCount}</span>
      </div>

      <div className="folder-orb-stack" aria-hidden="true" />
      <div className="folder-orb-circle">
        <Folder size={18} className="folder-orb-icon" />
      </div>

      <Handle type="target" position={Position.Left} className="node-handle" />
      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  );
});
