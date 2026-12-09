import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';

export interface ThreadStubNodeData extends Record<string, unknown> {
  hiddenPath: string;
  hiddenName: string;
  direction: 'outgoing' | 'incoming';
  color: string;
}

export type ThreadStubFlowNode = Node<ThreadStubNodeData, 'threadStub'>;

export const ThreadStubNode = memo(function ThreadStubNode({
  data,
}: NodeProps<ThreadStubFlowNode>) {
  const isOutgoing = data.direction === 'outgoing';
  const arrowLabel = isOutgoing ? `→ ${data.hiddenName}` : `${data.hiddenName} →`;

  return (
    <div
      className={`thread-stub-node ${isOutgoing ? 'is-outgoing' : 'is-incoming'}`}
      title={`Benang terpotong (${arrowLabel}) — klik untuk tampilkan node`}
    >
      <div
        className="thread-stub-tip"
        style={{
          borderColor: data.color,
          boxShadow: `0 0 8px ${data.color}66`,
        }}
      >
        <span className="thread-stub-slash" style={{ backgroundColor: data.color }} />
      </div>
      <span className="thread-stub-hint">{data.hiddenName}</span>

      <Handle
        type={isOutgoing ? 'target' : 'source'}
        position={isOutgoing ? Position.Left : Position.Right}
        className="thread-stub-handle"
      />
    </div>
  );
});
