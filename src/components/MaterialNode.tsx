import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { PinOff } from 'lucide-react';
import { PRIORITY_OPTIONS, type FileKind, type PriorityLevel } from '../types';

export interface MaterialNodeData extends Record<string, unknown> {
  filePath: string;
  name: string;
  folderLabel: string;
  kind: FileKind;
  priority?: PriorityLevel;
  isPinnedExternal: boolean;
  incomingCount: number;
  outgoingCount: number;
  onOpen: (filePath: string) => void;
  onUnpin?: (filePath: string) => void;
}

export type MaterialFlowNode = Node<MaterialNodeData, 'material'>;

export const MaterialNode = memo(function MaterialNode({ data, selected }: NodeProps<MaterialFlowNode>) {
  const priorityInfo = data.priority
    ? PRIORITY_OPTIONS.find((p) => p.value === data.priority)
    : undefined;

  return (
    <div
      className={`material-orb-node kind-${data.kind} ${
        data.priority ? `priority-${data.priority}` : ''
      } ${selected ? 'is-selected' : ''} ${data.isPinnedExternal ? 'is-pinned' : ''}`}
      title={`${data.name}\nFolder: ${data.folderLabel || 'Root'}${
        priorityInfo ? `\nPrioritas: ${priorityInfo.label}` : ''
      }\nBenang: ← ${data.incomingCount} · ${data.outgoingCount} →\nKlik dua kali untuk membuka`}
    >
      <div className="material-orb-label" title={data.filePath}>
        {priorityInfo && (
          <span
            className="orb-priority-dot"
            style={{ backgroundColor: priorityInfo.color }}
            title={priorityInfo.label}
          />
        )}
        {data.isPinnedExternal && <span className="orb-pin-mark">📌</span>}
        <span className="material-orb-name">{data.name}</span>
      </div>

      <div className="material-orb-circle">
        <div className="material-orb-core" />
      </div>

      {data.isPinnedExternal && data.onUnpin && (
        <button
          type="button"
          className="orb-unpin-btn"
          title="Lepas pin dari papan ini"
          onClick={(e) => {
            e.stopPropagation();
            data.onUnpin?.(data.filePath);
          }}
        >
          <PinOff size={11} />
        </button>
      )}

      <Handle type="target" position={Position.Left} className="node-handle" />
      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  );
});
