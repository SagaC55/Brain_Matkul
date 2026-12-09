import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Panel,
  MarkerType,
  useNodesState,
  useEdgesState,
  useViewport,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import { LayoutGrid } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { api } from './api';
import { MaterialNode, type MaterialFlowNode } from './components/MaterialNode';
import { ThreadStubNode, type ThreadStubFlowNode } from './components/ThreadStubNode';
import { FolderGroupNode, type FolderGroupFlowNode } from './components/FolderGroupNode';
import { FolderBoxNode, type FolderBoxFlowNode } from './components/FolderBoxNode';
import { SidebarTree } from './components/SidebarTree';
import { RightPanel, type RightPanelTab } from './components/RightPanel';
import { MaterialViewerModal } from './components/MaterialViewerModal';
import {
  THREAD_COLORS,
  type ParkingItem,
  type ParkingTag,
  type PriorityLevel,
  type ThreadLink,
  type WorkspaceEntry,
  type WorkspaceFile,
  type WorkspaceMeta,
  type WorkspacePayload,
} from './types';

type PriorityFilter = 'all' | 'hide-nice' | PriorityLevel;
type AppNode =
  | MaterialFlowNode
  | ThreadStubFlowNode
  | FolderGroupFlowNode
  | FolderBoxFlowNode;

const nodeTypes = {
  material: MaterialNode,
  threadStub: ThreadStubNode,
  folderGroup: FolderGroupNode,
  folderBox: FolderBoxNode,
};
const INITIAL_NODE_LIMIT = 20;
const NODE_LIMIT_STEP = 20;

function flattenFiles(entries: WorkspaceEntry[]): WorkspaceFile[] {
  const result: WorkspaceFile[] = [];
  for (const entry of entries) {
    if (entry.type === 'folder') {
      result.push(...flattenFiles(entry.children));
    } else {
      result.push(entry);
    }
  }
  return result;
}

function folderOf(filePath: string) {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function collectFolderPaths(entries: WorkspaceEntry[]): string[] {
  const result: string[] = [];
  for (const entry of entries) {
    if (entry.type === 'folder') {
      result.push(entry.path);
      result.push(...collectFolderPaths(entry.children));
    }
  }
  return result;
}

const MiniMapZoomHud = memo(function MiniMapZoomHud() {
  const { zoom } = useViewport();
  const { zoomTo } = useReactFlow();
  const pct = Math.round(zoom * 100);

  return (
    <Panel position="bottom-right" className="minimap-zoom-panel">
      <button
        type="button"
        className="minimap-zoom-badge"
        title="Level zoom saat ini (klik untuk reset ke 100%)"
        onClick={() => void zoomTo(1, { duration: 220 })}
      >
        Zoom {pct}%
      </button>
    </Panel>
  );
});

export function App() {
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [activeBoard, setActiveBoard] = useState<string>('');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [openedFilePath, setOpenedFilePath] = useState<string | null>(null);
  const [activeBrushColor, setActiveBrushColor] = useState<string>(THREAD_COLORS[0].value);
  const [activeBrushLabel, setActiveBrushLabel] = useState<string>(THREAD_COLORS[0].defaultLabel);
  const [nodeLimit, setNodeLimit] = useState<number>(INITIAL_NODE_LIMIT);
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [expandedCanvasFolders, setExpandedCanvasFolders] = useState<Record<string, boolean>>({});
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('connections');
  const [parkingInitialFile, setParkingInitialFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<AppNode, Edge> | null>(
    null
  );
  const pendingFocusPathRef = useRef<string | null>(null);
  const folderBoxDragLastRef = useRef<Record<string, { x: number; y: number }>>({});

  const [nodes, setNodes, onNodesChange] = useNodesState<AppNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const loadingRef = useRef<Promise<void> | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (loadingRef.current) return loadingRef.current;
    const promise = (async () => {
      try {
        const data = await api.getWorkspace();
        setWorkspace(data);
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat workspace lokal');
      } finally {
        loadingRef.current = null;
      }
    })();
    loadingRef.current = promise;
    return promise;
  }, []);

  const updateMeta = useCallback((updater: (prev: WorkspaceMeta) => WorkspaceMeta) => {
    setWorkspace((prev) => (prev ? { ...prev, meta: updater(prev.meta) } : prev));
  }, []);

  useEffect(() => {
    void loadWorkspace();

    const events = new EventSource('/api/workspace/events');
    const onWorkspaceChanged = () => {
      void loadWorkspace();
    };
    events.addEventListener('workspace-changed', onWorkspaceChanged);

    return () => {
      events.removeEventListener('workspace-changed', onWorkspaceChanged);
      events.close();
    };
  }, [loadWorkspace]);

  const allFiles = useMemo(
    () => (workspace ? flattenFiles(workspace.tree) : []),
    [workspace]
  );

  const fileMap = useMemo(() => {
    const map = new Map<string, WorkspaceFile>();
    for (const f of allFiles) map.set(f.path, f);
    return map;
  }, [allFiles]);

  const pinnedInActiveBoard = useMemo(
    () => workspace?.meta.pinned[activeBoard] || [],
    [workspace, activeBoard]
  );

  const priorities = useMemo(() => workspace?.meta.priorities || {}, [workspace]);
  const parkingLot = useMemo(() => workspace?.meta.parkingLot || [], [workspace]);
  const openParkingCount = useMemo(
    () => parkingLot.filter((item) => !item.done).length,
    [parkingLot]
  );

  const visibleFiles = useMemo(() => {
    if (!workspace) return [];
    let base: WorkspaceFile[];
    if (activeBoard === '') {
      base = allFiles;
    } else {
      const directFiles = allFiles.filter((f) => {
        const folder = folderOf(f.path);
        return folder === activeBoard || folder.startsWith(`${activeBoard}/`);
      });

      const seen = new Set(directFiles.map((f) => f.path));
      const pinnedFiles: WorkspaceFile[] = [];
      for (const pinnedPath of pinnedInActiveBoard) {
        if (!seen.has(pinnedPath)) {
          const found = fileMap.get(pinnedPath);
          if (found) {
            seen.add(pinnedPath);
            pinnedFiles.push(found);
          }
        }
      }
      base = [...directFiles, ...pinnedFiles];
    }

    if (priorityFilter === 'all') return base;
    if (priorityFilter === 'hide-nice') {
      return base.filter((f) => priorities[f.path] !== 'nice');
    }
    return base.filter((f) => priorities[f.path] === priorityFilter);
  }, [workspace, activeBoard, allFiles, pinnedInActiveBoard, fileMap, priorityFilter, priorities]);

  const allFolderPaths = useMemo(
    () => (workspace ? collectFolderPaths(workspace.tree) : []),
    [workspace]
  );

  const canvasBundle = useMemo(() => {
    const directFiles: WorkspaceFile[] = [];
    const folderMap = new Map<
      string,
      { folderPath: string; name: string; files: WorkspaceFile[]; subfolders: Set<string> }
    >();
    const bundledFileOwner = new Map<string, string>();

    const ensureFolderEntry = (folderPath: string) => {
      let entry = folderMap.get(folderPath);
      if (!entry) {
        const parts = folderPath.split('/');
        entry = {
          folderPath,
          name: parts[parts.length - 1],
          files: [],
          subfolders: new Set<string>(),
        };
        folderMap.set(folderPath, entry);
      }
      return entry;
    };

    const resolveCollapsedFolder = (folder: string): string | null => {
      const relInside = activeBoard
        ? folder === activeBoard
          ? ''
          : folder.startsWith(`${activeBoard}/`)
            ? folder.slice(activeBoard.length + 1)
            : ''
        : folder;
      if (!relInside) return null;

      const segments = relInside.split('/');
      for (let i = 1; i <= segments.length; i += 1) {
        const subRel = segments.slice(0, i).join('/');
        const fullFolder = activeBoard ? `${activeBoard}/${subRel}` : subRel;
        if (!expandedCanvasFolders[fullFolder]) {
          return fullFolder;
        }
      }
      return null;
    };

    for (const file of visibleFiles) {
      const folder = folderOf(file.path);
      const isPinnedExternal =
        activeBoard !== '' &&
        folder !== activeBoard &&
        !folder.startsWith(`${activeBoard}/`);

      if (isPinnedExternal) {
        directFiles.push(file);
        continue;
      }

      const collapsedTarget = resolveCollapsedFolder(folder);
      if (!collapsedTarget) {
        directFiles.push(file);
      } else {
        bundledFileOwner.set(file.path, collapsedTarget);
        const entry = ensureFolderEntry(collapsedTarget);
        entry.files.push(file);
        if (folder !== collapsedTarget) {
          const sub = folder.slice(collapsedTarget.length + 1).split('/')[0];
          if (sub) entry.subfolders.add(sub);
        }
      }
    }

    if (priorityFilter === 'all') {
      for (const fp of allFolderPaths) {
        if (activeBoard !== '' && fp !== activeBoard && !fp.startsWith(`${activeBoard}/`)) {
          continue;
        }
        const collapsedTarget = resolveCollapsedFolder(fp);
        if (collapsedTarget) {
          const entry = ensureFolderEntry(collapsedTarget);
          if (fp !== collapsedTarget) {
            const sub = fp.slice(collapsedTarget.length + 1).split('/')[0];
            if (sub) entry.subfolders.add(sub);
          }
        }
      }
    }

    const folderEntries = Array.from(folderMap.values());
    const totalCount = folderEntries.length + directFiles.length;

    const limitedFolders: typeof folderEntries = [];
    const limitedFiles: WorkspaceFile[] = [];
    let budget = nodeLimit;

    for (const f of folderEntries) {
      if (budget <= 0) break;
      limitedFolders.push(f);
      budget -= 1;
    }
    for (const f of directFiles) {
      if (budget <= 0) break;
      limitedFiles.push(f);
      budget -= 1;
    }

    if (selectedFilePath && !limitedFiles.some((f) => f.path === selectedFilePath)) {
      const selected = directFiles.find((f) => f.path === selectedFilePath);
      if (selected) limitedFiles.push(selected);
    }

    return {
      totalCount,
      displayedFolders: limitedFolders,
      displayedFiles: limitedFiles,
      bundledFileOwner,
    };
  }, [
    visibleFiles,
    allFolderPaths,
    activeBoard,
    expandedCanvasFolders,
    priorityFilter,
    nodeLimit,
    selectedFilePath,
  ]);

  const handleCollapseFolder = useCallback(
    (folderPath: string) => {
      const boxNode = flowInstance?.getNode(`box::${folderPath}`);
      const folderNodeId = `folder::${folderPath}`;
      if (boxNode) {
        const nextPos = { x: boxNode.position.x + 24, y: boxNode.position.y + 42 };
        void api.savePositions(activeBoard, { [folderNodeId]: nextPos });
        updateMeta((meta) => ({
          ...meta,
          positions: {
            ...meta.positions,
            [activeBoard]: { ...(meta.positions[activeBoard] || {}), [folderNodeId]: nextPos },
          },
        }));
      }

      const prefix = `${folderPath}/`;
      setExpandedCanvasFolders((prev) => {
        const next = { ...prev };
        delete next[folderPath];
        for (const key of Object.keys(next)) {
          if (key.startsWith(prefix)) delete next[key];
        }
        return next;
      });
    },
    [activeBoard, flowInstance, updateMeta]
  );

  const handleUnpin = useCallback(
    async (itemPath: string) => {
      const res = await api.togglePin(activeBoard, itemPath, false);
      updateMeta((meta) => ({
        ...meta,
        pinned: { ...meta.pinned, [activeBoard]: res.pinned },
      }));
    },
    [activeBoard, updateMeta]
  );

  useEffect(() => {
    if (!workspace) return;

    const boardPositions = workspace.meta.positions[activeBoard] || {};
    const threads = workspace.meta.threads;
    const { displayedFolders, displayedFiles, bundledFileOwner } = canvasBundle;
    const displayedFileSet = new Set(displayedFiles.map((f) => f.path));
    const displayedFolderSet = new Set(displayedFolders.map((f) => f.folderPath));

    const incomingMap = new Map<string, number>();
    const outgoingMap = new Map<string, number>();
    for (const t of threads) {
      incomingMap.set(t.targetPath, (incomingMap.get(t.targetPath) || 0) + 1);
      outgoingMap.set(t.sourcePath, (outgoingMap.get(t.sourcePath) || 0) + 1);
    }

    const nodePosMap = new Map<string, { x: number; y: number }>();

    const folderNodes: FolderGroupFlowNode[] = displayedFolders.map((folderItem, idx) => {
      const nodeId = `folder::${folderItem.folderPath}`;
      let pos = boardPositions[nodeId];
      if (!pos) {
        const firstChildWithPos = folderItem.files.find((f) => boardPositions[f.path]);
        if (firstChildWithPos) {
          pos = boardPositions[firstChildWithPos.path];
        } else {
          const col = idx % 4;
          const row = Math.floor(idx / 4);
          pos = { x: 80 + col * 240, y: 90 + row * 160 };
        }
      }
      nodePosMap.set(nodeId, pos);

      return {
        id: nodeId,
        type: 'folderGroup',
        position: pos,
        selected: false,
        data: {
          folderPath: folderItem.folderPath,
          name: folderItem.name,
          childCount: folderItem.files.length,
          subfolderCount: folderItem.subfolders.size,
        },
      };
    });

    const materialNodes: MaterialFlowNode[] = displayedFiles.map((file, idx) => {
      const globalIdx = displayedFolders.length + idx;
      const savedPos = boardPositions[file.path];
      const col = globalIdx % 4;
      const row = Math.floor(globalIdx / 4);
      const pos = savedPos || { x: 80 + col * 240, y: 90 + row * 160 };
      nodePosMap.set(file.path, pos);

      const folder = folderOf(file.path);
      const isPinnedExternal =
        activeBoard !== '' &&
        folder !== activeBoard &&
        !folder.startsWith(`${activeBoard}/`);

      return {
        id: file.path,
        type: 'material',
        position: pos,
        selected: file.path === selectedFilePath,
        data: {
          filePath: file.path,
          name: file.name,
          folderLabel: folder || 'Root',
          kind: file.kind,
          priority: priorities[file.path],
          isPinnedExternal,
          incomingCount: incomingMap.get(file.path) || 0,
          outgoingCount: outgoingMap.get(file.path) || 0,
          onUnpin: isPinnedExternal ? handleUnpin : undefined,
        },
      };
    });

    const resolveCanvasEndpoint = (filePath: string): string | null => {
      if (displayedFileSet.has(filePath)) return filePath;
      const ownerFolder = bundledFileOwner.get(filePath);
      if (ownerFolder && displayedFolderSet.has(ownerFolder)) {
        return `folder::${ownerFolder}`;
      }
      return null;
    };

    const fullEdges: Edge[] = [];
    const folderBundleGroups = new Map<string, ThreadLink[]>();
    const cutThreads: Array<{
      thread: ThreadLink;
      anchorId: string;
      hiddenPath: string;
      direction: 'outgoing' | 'incoming';
    }> = [];

    for (const t of threads) {
      const src = resolveCanvasEndpoint(t.sourcePath);
      const tgt = resolveCanvasEndpoint(t.targetPath);
      if (src && tgt) {
        if (src === tgt) continue;
        if (src.startsWith('folder::') || tgt.startsWith('folder::')) {
          const bundleKey = `${src}-->${tgt}`;
          const list = folderBundleGroups.get(bundleKey) || [];
          list.push(t);
          folderBundleGroups.set(bundleKey, list);
        } else {
          fullEdges.push({
            id: t.id,
            source: src,
            target: tgt,
            label: t.label,
            selected: t.id === selectedThreadId,
            animated: t.id === selectedThreadId,
            style: { stroke: t.color, strokeWidth: t.id === selectedThreadId ? 3.5 : 2.2 },
            labelStyle: { fill: '#e2e8f0', fontSize: 11, fontWeight: 600 },
            labelBgStyle: { fill: '#0f172a', fillOpacity: 0.9 },
            labelBgPadding: [6, 3],
            markerEnd: { type: MarkerType.ArrowClosed, color: t.color },
          });
        }
      } else if (src && fileMap.has(t.targetPath)) {
        cutThreads.push({
          thread: t,
          anchorId: src,
          hiddenPath: t.targetPath,
          direction: 'outgoing',
        });
      } else if (tgt && fileMap.has(t.sourcePath)) {
        cutThreads.push({
          thread: t,
          anchorId: tgt,
          hiddenPath: t.sourcePath,
          direction: 'incoming',
        });
      }
    }

    for (const [bundleKey, group] of folderBundleGroups.entries()) {
      const [src, tgt] = bundleKey.split('-->');
      const primary = group[0];
      const isSelected = group.some((t) => t.id === selectedThreadId);
      const label = group.length === 1 ? primary.label : `${group.length} benang`;
      fullEdges.push({
        id: group.length === 1 ? primary.id : `bundle::${bundleKey}`,
        source: src,
        target: tgt,
        label,
        selected: isSelected,
        animated: isSelected,
        style: {
          stroke: primary.color,
          strokeWidth: isSelected ? 3.5 : Math.min(4, 2 + (group.length - 1) * 0.5),
        },
        labelStyle: { fill: '#e2e8f0', fontSize: 11, fontWeight: 600 },
        labelBgStyle: { fill: '#0f172a', fillOpacity: 0.9 },
        labelBgPadding: [6, 3],
        markerEnd: { type: MarkerType.ArrowClosed, color: primary.color },
      });
    }

    const groupedStubs = new Map<string, typeof cutThreads>();
    for (const item of cutThreads) {
      const key = `${item.anchorId}::${item.direction}`;
      const list = groupedStubs.get(key) || [];
      list.push(item);
      groupedStubs.set(key, list);
    }

    const stubNodes: ThreadStubFlowNode[] = [];
    const cutEdges: Edge[] = [];

    for (const items of groupedStubs.values()) {
      const total = items.length;
      items.forEach((item, idx) => {
        const anchorPos = nodePosMap.get(item.anchorId) || { x: 80, y: 90 };
        const isOutgoing = item.direction === 'outgoing';
        const dx = isOutgoing ? 120 : -134;
        const dy = (idx - (total - 1) / 2) * 34;
        const stubId = `stub::${item.thread.id}`;
        const hiddenFile = fileMap.get(item.hiddenPath);
        const hiddenName = hiddenFile?.name || item.hiddenPath.split('/').pop() || item.hiddenPath;

        stubNodes.push({
          id: stubId,
          type: 'threadStub',
          position: {
            x: anchorPos.x + dx,
            y: anchorPos.y + 15 + dy,
          },
          draggable: false,
          selectable: false,
          connectable: false,
          data: {
            hiddenPath: item.hiddenPath,
            hiddenName,
            direction: item.direction,
            color: item.thread.color,
          },
        });

        const isSel = item.thread.id === selectedThreadId;
        cutEdges.push({
          id: item.thread.id,
          source: isOutgoing ? item.anchorId : stubId,
          target: isOutgoing ? stubId : item.anchorId,
          label: item.thread.label,
          selected: isSel,
          animated: false,
          style: {
            stroke: item.thread.color,
            strokeWidth: isSel ? 3 : 2,
            strokeDasharray: '5 5',
            opacity: isSel ? 1 : 0.78,
          },
          labelStyle: { fill: '#cbd5e1', fontSize: 10, fontWeight: 600 },
          labelBgStyle: { fill: '#0f172a', fillOpacity: 0.85 },
          labelBgPadding: [5, 2],
          ...(isOutgoing ? {} : { markerEnd: { type: MarkerType.ArrowClosed, color: item.thread.color } }),
        });
      });
    }

    // Build Bundle Kotak (FolderBoxFlowNode) wrappers bottom-up for expanded folders
    const expandedFoldersActive = Object.entries(expandedCanvasFolders)
      .filter(([, isOpen]) => isOpen)
      .map(([fp]) => fp)
      .filter((fp) => {
        if (activeBoard && !fp.startsWith(`${activeBoard}/`)) return false;
        const rel = activeBoard ? fp.slice(activeBoard.length + 1) : fp;
        const parts = rel.split('/');
        for (let i = 1; i < parts.length; i += 1) {
          const anc = activeBoard
            ? `${activeBoard}/${parts.slice(0, i).join('/')}`
            : parts.slice(0, i).join('/');
          if (!expandedCanvasFolders[anc]) return false;
        }
        return true;
      })
      .sort((a, b) => b.split('/').length - a.split('/').length);

    const boxGeometryMap = new Map<
      string,
      {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
        itemCount: number;
        descendantIds: string[];
      }
    >();

    for (const fp of expandedFoldersActive) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let itemCount = 0;
      const descendantIds: string[] = [];

      for (const file of displayedFiles) {
        if (folderOf(file.path) === fp) {
          const p = nodePosMap.get(file.path);
          if (!p) continue;
          descendantIds.push(file.path);
          itemCount += 1;
          minX = Math.min(minX, p.x - 42);
          minY = Math.min(minY, p.y - 68);
          maxX = Math.max(maxX, p.x + 44 + 42);
          maxY = Math.max(maxY, p.y + 44 + 26);
        }
      }

      for (const subFolder of displayedFolders) {
        if (folderOf(subFolder.folderPath) === fp) {
          const subNodeId = `folder::${subFolder.folderPath}`;
          const p = nodePosMap.get(subNodeId);
          if (!p) continue;
          descendantIds.push(subNodeId);
          itemCount += 1;
          minX = Math.min(minX, p.x - 42);
          minY = Math.min(minY, p.y - 68);
          maxX = Math.max(maxX, p.x + 50 + 42);
          maxY = Math.max(maxY, p.y + 50 + 26);
        }
      }

      for (const [subPath, subBox] of boxGeometryMap.entries()) {
        if (folderOf(subPath) === fp) {
          descendantIds.push(`box::${subPath}`, ...subBox.descendantIds);
          itemCount += 1;
          minX = Math.min(minX, subBox.minX - 20);
          minY = Math.min(minY, subBox.minY - 46);
          maxX = Math.max(maxX, subBox.maxX + 20);
          maxY = Math.max(maxY, subBox.maxY + 20);
        }
      }

      if (!Number.isFinite(minX)) {
        const fallback = boardPositions[`folder::${fp}`] || { x: 80, y: 90 };
        minX = fallback.x - 24;
        minY = fallback.y - 42;
        maxX = minX + 210;
        maxY = minY + 125;
      }

      boxGeometryMap.set(fp, {
        minX,
        minY,
        maxX,
        maxY,
        itemCount,
        descendantIds,
      });
    }

    const folderBoxNodes: FolderBoxFlowNode[] = Array.from(boxGeometryMap.entries())
      .sort((a, b) => a[0].split('/').length - b[0].split('/').length)
      .map(([fp, box]) => {
        const parts = fp.split('/');
        const depth = parts.length - 1;
        return {
          id: `box::${fp}`,
          type: 'folderBox',
          position: { x: box.minX, y: box.minY },
          style: {
            width: Math.max(200, box.maxX - box.minX),
            height: Math.max(120, box.maxY - box.minY),
          },
          zIndex: -50 + depth,
          dragHandle: '.folder-box-header',
          selectable: false,
          connectable: false,
          data: {
            folderPath: fp,
            name: parts[parts.length - 1],
            itemCount: box.itemCount,
            depth,
            descendantNodeIds: box.descendantIds,
            onCollapse: handleCollapseFolder,
          },
        };
      });

    setNodes([...folderBoxNodes, ...folderNodes, ...materialNodes, ...stubNodes]);
    setEdges([...fullEdges, ...cutEdges]);
  }, [
    workspace,
    activeBoard,
    canvasBundle,
    expandedCanvasFolders,
    fileMap,
    priorities,
    selectedFilePath,
    selectedThreadId,
    handleUnpin,
    handleCollapseFolder,
    setNodes,
    setEdges,
  ]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<AppNode>[]) => {
      onNodesChange(changes);
    },
    [onNodesChange]
  );

  const handleNodeDragStart = useCallback((_: unknown, node: AppNode) => {
    if (node.type === 'folderBox') {
      folderBoxDragLastRef.current[node.id] = { ...node.position };
    }
  }, []);

  const handleNodeDrag = useCallback(
    (_: unknown, node: AppNode) => {
      if (node.type !== 'folderBox') return;
      const prev = folderBoxDragLastRef.current[node.id];
      if (!prev) {
        folderBoxDragLastRef.current[node.id] = { ...node.position };
        return;
      }
      const dx = node.position.x - prev.x;
      const dy = node.position.y - prev.y;
      if (dx === 0 && dy === 0) return;

      folderBoxDragLastRef.current[node.id] = { ...node.position };
      const descendantSet = new Set(node.data.descendantNodeIds);

      setNodes((current) =>
        current.map((item) => {
          if (descendantSet.has(item.id)) {
            return {
              ...item,
              position: { x: item.position.x + dx, y: item.position.y + dy },
            };
          }
          return item;
        })
      );
    },
    [setNodes]
  );

  const handleNodeDragStop = useCallback(
    async (_: unknown, node: AppNode, draggedNodes?: AppNode[]) => {
      if (node.type === 'folderBox') {
        delete folderBoxDragLastRef.current[node.id];
        const updates: Record<string, { x: number; y: number }> = {};
        for (const descId of node.data.descendantNodeIds) {
          if (descId.startsWith('box::')) continue;
          const childNode = flowInstance?.getNode(descId);
          if (childNode) {
            updates[descId] = childNode.position;
          }
        }
        if (Object.keys(updates).length === 0) return;
        await api.savePositions(activeBoard, updates);
        updateMeta((meta) => ({
          ...meta,
          positions: {
            ...meta.positions,
            [activeBoard]: { ...(meta.positions[activeBoard] || {}), ...updates },
          },
        }));
        return;
      }

      const candidates = draggedNodes && draggedNodes.length > 0 ? draggedNodes : [node];
      const moved = candidates.filter(
        (item) => item.type === 'material' || item.type === 'folderGroup'
      );
      if (moved.length === 0) return;
      const updates: Record<string, { x: number; y: number }> = {};
      for (const item of moved) {
        updates[item.id] = item.position;
      }
      await api.savePositions(activeBoard, updates);
      updateMeta((meta) => ({
        ...meta,
        positions: {
          ...meta.positions,
          [activeBoard]: { ...(meta.positions[activeBoard] || {}), ...updates },
        },
      }));
    },
    [activeBoard, flowInstance, updateMeta]
  );

  const handleSelectionDragStop = useCallback(
    async (_: unknown, selectedNodes: AppNode[]) => {
      const moved = selectedNodes.filter(
        (item) => item.type === 'material' || item.type === 'folderGroup'
      );
      if (moved.length === 0) return;
      const updates: Record<string, { x: number; y: number }> = {};
      for (const item of moved) {
        updates[item.id] = item.position;
      }
      await api.savePositions(activeBoard, updates);
      updateMeta((meta) => ({
        ...meta,
        positions: {
          ...meta.positions,
          [activeBoard]: { ...(meta.positions[activeBoard] || {}), ...updates },
        },
      }));
    },
    [activeBoard, updateMeta]
  );

  const handleUnbundleFolder = useCallback(
    async (folderPath: string, originPos: { x: number; y: number }) => {
      if (workspace) {
        const childPrefix = `${folderPath}/`;
        const directChildren = visibleFiles.filter((f) => folderOf(f.path) === folderPath);
        const childSubfolders = Array.from(
          new Set(
            allFolderPaths
              .filter((fp) => fp.startsWith(childPrefix))
              .map((fp) => `${folderPath}/${fp.slice(childPrefix.length).split('/')[0]}`)
          )
        );

        const itemIds = [
          ...childSubfolders.map((sub) => `folder::${sub}`),
          ...directChildren.map((file) => file.path),
        ];

        const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(itemIds.length))));
        const updates: Record<string, { x: number; y: number }> = {};
        itemIds.forEach((id, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          updates[id] = {
            x: originPos.x + col * 185,
            y: originPos.y + row * 125,
          };
        });

        if (Object.keys(updates).length > 0) {
          await api.savePositions(activeBoard, updates);
          updateMeta((meta) => ({
            ...meta,
            positions: {
              ...meta.positions,
              [activeBoard]: { ...(meta.positions[activeBoard] || {}), ...updates },
            },
          }));
        }
      }

      setExpandedCanvasFolders((prev) => ({ ...prev, [folderPath]: true }));
    },
    [workspace, activeBoard, visibleFiles, allFolderPaths, updateMeta]
  );

  const handleAutoLayout = useCallback(async () => {
    const { displayedFolders, displayedFiles } = canvasBundle;
    const total = displayedFolders.length + displayedFiles.length;
    if (!workspace || total === 0) return;

    const ids: string[] = [
      ...displayedFolders.map((f) => `folder::${f.folderPath}`),
      ...displayedFiles.map((f) => f.path),
    ];

    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(ids.length))));
    const updates: Record<string, { x: number; y: number }> = {};
    ids.forEach((id, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      updates[id] = { x: 80 + col * 240, y: 90 + row * 160 };
    });

    await api.savePositions(activeBoard, updates);
    updateMeta((meta) => ({
      ...meta,
      positions: {
        ...meta.positions,
        [activeBoard]: { ...(meta.positions[activeBoard] || {}), ...updates },
      },
    }));
    window.requestAnimationFrame(() => {
      void flowInstance?.fitView({ padding: 0.25, duration: 300 });
    });
  }, [workspace, canvasBundle, activeBoard, updateMeta, flowInstance]);

  const handleConnect = useCallback(
    async (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      if (conn.source.startsWith('folder::') || conn.target.startsWith('folder::')) return;
      const res = await api.createThread({
        sourcePath: conn.source,
        targetPath: conn.target,
        label: activeBrushLabel.trim() || 'Terhubung',
        color: activeBrushColor,
      });
      updateMeta((meta) => ({ ...meta, threads: [...meta.threads, res.thread] }));
    },
    [activeBrushColor, activeBrushLabel, updateMeta]
  );

  const focusNodeById = useCallback(
    (filePath: string) => {
      if (!flowInstance) return false;
      const node = flowInstance.getNode(filePath);
      if (!node) return false;
      const zoom = Math.max(flowInstance.getZoom(), 0.95);
      void flowInstance.setCenter(node.position.x + 22, node.position.y + 22, {
        zoom,
        duration: 300,
      });
      return true;
    },
    [flowInstance]
  );

  useEffect(() => {
    if (!pendingFocusPathRef.current) return;
    if (focusNodeById(pendingFocusPathRef.current)) {
      pendingFocusPathRef.current = null;
    }
  }, [nodes, focusNodeById]);

  const handleSelectFile = useCallback(
    (filePath: string, focusCamera = true) => {
      const folder = folderOf(filePath);
      if (folder) {
        const relInside = activeBoard
          ? folder === activeBoard
            ? ''
            : folder.startsWith(`${activeBoard}/`)
              ? folder.slice(activeBoard.length + 1)
              : ''
          : folder;
        if (relInside) {
          const segments = relInside.split('/');
          setExpandedCanvasFolders((prev) => {
            const next = { ...prev };
            let changed = false;
            for (let i = 1; i <= segments.length; i += 1) {
              const subRel = segments.slice(0, i).join('/');
              const full = activeBoard ? `${activeBoard}/${subRel}` : subRel;
              if (!next[full]) {
                next[full] = true;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      }

      setSelectedFilePath(filePath);
      setSelectedThreadId(null);
      if (focusCamera && !focusNodeById(filePath)) {
        pendingFocusPathRef.current = filePath;
      }
    },
    [activeBoard, focusNodeById]
  );

  const selectedFile = selectedFilePath ? fileMap.get(selectedFilePath) || null : null;
  const selectedThread: ThreadLink | null =
    selectedThreadId && workspace
      ? workspace.meta.threads.find((t) => t.id === selectedThreadId) || null
      : null;
  const openedFile = openedFilePath ? fileMap.get(openedFilePath) || null : null;

  const switchWorkspaceRoot = useCallback(async (newDir: string) => {
    try {
      const data = await api.setRootDir(newDir);
      setWorkspace(data);
      setActiveBoard('');
      setExpandedCanvasFolders({});
      setNodeLimit(INITIAL_NODE_LIMIT);
      setSelectedFilePath(null);
      setSelectedThreadId(null);
      setOpenedFilePath(null);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengganti folder workspace');
      throw err;
    }
  }, []);

  const handlePickRootDir = useCallback(async () => {
    try {
      const picked = await api.pickFolder();
      if (!picked.canceled && picked.path) {
        await switchWorkspaceRoot(picked.path);
        return picked.path;
      }
      return null;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memilih folder workspace');
      return null;
    }
  }, [switchWorkspaceRoot]);

  const handleSelectBoard = useCallback((folderPath: string) => {
    setActiveBoard(folderPath);
    setExpandedCanvasFolders({});
    setNodeLimit(INITIAL_NODE_LIMIT);
    setSelectedThreadId(null);
  }, []);

  const handleSidebarSelectFile = useCallback(
    (filePath: string) => handleSelectFile(filePath, true),
    [handleSelectFile]
  );

  const handleOpenFileModal = useCallback((filePath: string) => {
    setOpenedFilePath(filePath);
  }, []);

  const handleCreateFolder = useCallback(
    async (parentPath: string, name: string) => {
      await api.createFolder(parentPath, name);
      await loadWorkspace();
    },
    [loadWorkspace]
  );

  const handleCreateNote = useCallback(
    async (folderPath: string, name: string) => {
      const res = await api.saveNote({
        folderPath,
        name,
        content: `# ${name.replace(/\.[^.]+$/, '')}\n\nTulis catatan materi di sini...\n`,
      });
      await loadWorkspace();
      setSelectedFilePath(res.path);
      setOpenedFilePath(res.path);
    },
    [loadWorkspace]
  );

  const handleRenameItem = useCallback(
    async (oldPath: string, newName: string) => {
      try {
        const { newPath } = await api.renameItem(oldPath, newName);
        const remap = (current: string | null) => {
          if (!current) return current;
          if (current === oldPath) return newPath;
          if (current.startsWith(`${oldPath}/`)) return `${newPath}${current.slice(oldPath.length)}`;
          return current;
        };
        setSelectedFilePath((prev) => remap(prev));
        setOpenedFilePath((prev) => remap(prev));
        setActiveBoard((prev) => remap(prev) || '');
        setErrorMsg(null);
        await loadWorkspace();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah nama');
      }
    },
    [loadWorkspace]
  );

  const handleDeleteItem = useCallback(
    async (itemPath: string) => {
      await api.deleteItem(itemPath);
      setSelectedFilePath((prev) => (prev === itemPath ? null : prev));
      setOpenedFilePath((prev) => (prev === itemPath ? null : prev));
      setActiveBoard((prev) => (prev === itemPath ? '' : prev));
      await loadWorkspace();
    },
    [loadWorkspace]
  );

  const handlePinToBoard = useCallback(
    async (filePath: string) => {
      const res = await api.togglePin(activeBoard, filePath, true);
      updateMeta((meta) => ({
        ...meta,
        pinned: { ...meta.pinned, [activeBoard]: res.pinned },
      }));
    },
    [activeBoard, updateMeta]
  );

  const handleChangePriority = useCallback(
    async (filePath: string, priority: PriorityLevel | null) => {
      const res = await api.setPriority(filePath, priority);
      updateMeta((meta) => ({ ...meta, priorities: res.priorities }));
    },
    [updateMeta]
  );

  const handleParkSelected = useCallback((filePath: string) => {
    setParkingInitialFile(filePath);
    setRightPanelTab('parking');
    setRightPanelCollapsed(false);
  }, []);

  const handleToggleRightCollapse = useCallback(() => {
    setRightPanelCollapsed((prev) => !prev);
  }, []);

  const handleCreateThread = useCallback(
    async (payload: {
      sourcePath: string;
      targetPath: string;
      label: string;
      color: string;
      note?: string;
    }) => {
      const res = await api.createThread(payload);
      updateMeta((meta) => ({ ...meta, threads: [...meta.threads, res.thread] }));
    },
    [updateMeta]
  );

  const handleUpdateThread = useCallback(
    async (id: string, payload: Partial<Pick<ThreadLink, 'label' | 'color' | 'note'>>) => {
      const res = await api.updateThread(id, payload);
      updateMeta((meta) => ({
        ...meta,
        threads: meta.threads.map((t) => (t.id === id ? res.thread : t)),
      }));
    },
    [updateMeta]
  );

  const handleDeleteThread = useCallback(
    async (id: string) => {
      await api.deleteThread(id);
      setSelectedThreadId((prev) => (prev === id ? null : prev));
      updateMeta((meta) => ({
        ...meta,
        threads: meta.threads.filter((t) => t.id !== id),
      }));
    },
    [updateMeta]
  );

  const handleCreateParking = useCallback(
    async (payload: { text: string; tag: ParkingTag; filePath?: string }) => {
      const res = await api.createParkingItem(payload);
      updateMeta((meta) => ({ ...meta, parkingLot: [res.item, ...meta.parkingLot] }));
    },
    [updateMeta]
  );

  const handleUpdateParking = useCallback(
    async (id: string, payload: Partial<Pick<ParkingItem, 'text' | 'tag' | 'done'>>) => {
      const res = await api.updateParkingItem(id, payload);
      updateMeta((meta) => ({
        ...meta,
        parkingLot: meta.parkingLot.map((item) => (item.id === id ? res.item : item)),
      }));
    },
    [updateMeta]
  );

  const handleDeleteParking = useCallback(
    async (id: string) => {
      await api.deleteParkingItem(id);
      updateMeta((meta) => ({
        ...meta,
        parkingLot: meta.parkingLot.filter((item) => item.id !== id),
      }));
    },
    [updateMeta]
  );

  return (
    <div className={`app-shell ${rightPanelCollapsed ? 'is-right-collapsed' : ''}`}>
      <SidebarTree
        rootDir={workspace?.rootDir || '...'}
        tree={workspace?.tree || []}
        activeBoard={activeBoard}
        selectedFilePath={selectedFilePath}
        pinnedInActiveBoard={pinnedInActiveBoard}
        priorities={priorities}
        onSelectBoard={handleSelectBoard}
        onSelectFile={handleSidebarSelectFile}
        onOpenFile={handleOpenFileModal}
        onPickRootDir={handlePickRootDir}
        onCreateFolder={handleCreateFolder}
        onCreateNote={handleCreateNote}
        onRenameItem={handleRenameItem}
        onDeleteItem={handleDeleteItem}
        onPinToBoard={handlePinToBoard}
      />

      <main className="workspace-main">
        <header className="topbar">
          <div className="topbar-row">
            <div className="topbar-left">
              <span className="board-badge" title={activeBoard || 'Peta Global Semua Matkul'}>
                {activeBoard ? `Folder: ${activeBoard}` : 'Peta Global'}
              </span>
              <span className="board-stats">
                {canvasBundle.displayedFolders.length + canvasBundle.displayedFiles.length <
                canvasBundle.totalCount
                  ? `${canvasBundle.displayedFolders.length + canvasBundle.displayedFiles.length}/${
                      canvasBundle.totalCount
                    } node`
                  : `${canvasBundle.totalCount} node`}{' '}
                · {edges.length} benang
              </span>
              {canvasBundle.totalCount > INITIAL_NODE_LIMIT && (
                <div className="node-limit-controls">
                  {canvasBundle.displayedFolders.length + canvasBundle.displayedFiles.length <
                    canvasBundle.totalCount && (
                    <>
                      <button
                        type="button"
                        className="mini-pill-btn"
                        onClick={() => setNodeLimit((n) => n + NODE_LIMIT_STEP)}
                      >
                        +20 Node
                      </button>
                      <button
                        type="button"
                        className="mini-pill-btn is-muted"
                        onClick={() => {
                          if (
                            canvasBundle.totalCount <= 150 ||
                            window.confirm(
                              `Tampilkan semua ${canvasBundle.totalCount} node sekaligus? Ini mungkin terasa berat.`
                            )
                          ) {
                            setNodeLimit(canvasBundle.totalCount);
                          }
                        }}
                      >
                        Semua
                      </button>
                    </>
                  )}
                  {nodeLimit > INITIAL_NODE_LIMIT && (
                    <button
                      type="button"
                      className="mini-pill-btn is-muted"
                      onClick={() => setNodeLimit(INITIAL_NODE_LIMIT)}
                    >
                      Ringkas
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="topbar-actions">
              <select
                className="priority-filter-select"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
                title="Filter materi berdasarkan urgensi tugas/ujian"
              >
                <option value="all">Prioritas: Semua</option>
                <option value="hide-nice">Mode Mepet (Sisihkan Nice)</option>
                <option value="must">Hanya Must Know</option>
                <option value="should">Hanya Should Know</option>
                <option value="nice">Hanya Nice to Know</option>
              </select>
              <button
                type="button"
                className="mini-pill-btn topbar-layout-btn"
                onClick={() => void handleAutoLayout()}
                disabled={canvasBundle.totalCount === 0}
                title="Rapikan posisi node secara otomatis"
              >
                <LayoutGrid size={12} /> Rapikan
              </button>
            </div>
          </div>

          <div className="topbar-brush">
            <span className="brush-label">Benang Baru:</span>
            <div className="brush-colors">
              {THREAD_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={`color-dot ${activeBrushColor === c.value ? 'is-active' : ''}`}
                  style={{ backgroundColor: c.value }}
                  title={c.name}
                  onClick={() => {
                    setActiveBrushColor(c.value);
                    setActiveBrushLabel(c.defaultLabel);
                  }}
                />
              ))}
            </div>
            <input
              className="brush-input"
              value={activeBrushLabel}
              onChange={(e) => setActiveBrushLabel(e.target.value)}
              placeholder="Label benang..."
              title="Label otomatis saat kamu menarik benang antar node"
            />
          </div>
        </header>

        {errorMsg && <div className="error-banner">{errorMsg}</div>}

        <div className="canvas-wrap">
          <ReactFlow
            key={workspace?.rootDir || 'default'}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onInit={setFlowInstance}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStart={handleNodeDragStart}
            onNodeDrag={handleNodeDrag}
            onNodeDragStop={handleNodeDragStop}
            onSelectionDragStop={handleSelectionDragStop}
            onConnect={handleConnect}
            onNodeClick={(_, node) => {
              if (node.type === 'folderGroup' || node.type === 'folderBox') return;
              if (node.type === 'threadStub') {
                const hiddenPath = node.data.hiddenPath;
                const inCurrentBoard = visibleFiles.some((f) => f.path === hiddenPath);
                if (!inCurrentBoard) {
                  setActiveBoard('');
                  setPriorityFilter('all');
                }
                handleSelectFile(hiddenPath, true);
                return;
              }
              handleSelectFile(node.id, false);
            }}
            onNodeDoubleClick={(_, node) => {
              if (node.type === 'folderGroup') {
                void handleUnbundleFolder(node.data.folderPath, node.position);
                return;
              }
              if (node.type === 'material') {
                setOpenedFilePath(node.id);
              }
            }}
            onEdgeClick={(_, edge) => {
              if (edge.id.startsWith('bundle::')) return;
              setSelectedThreadId(edge.id);
              setSelectedFilePath(null);
            }}
            onPaneClick={() => {
              setSelectedFilePath(null);
              setSelectedThreadId(null);
            }}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            onlyRenderVisibleElements
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} size={1.2} color="#1e293b" />
            <Controls />
            <MiniMapZoomHud />
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => {
                if (n.type === 'threadStub') return 'transparent';
                if (n.type === 'folderBox') return 'rgba(251, 191, 36, 0.18)';
                if (n.type === 'folderGroup') return '#fbbf24';
                return '#3b82f6';
              }}
              bgColor="#0b1120"
              maskColor="rgba(2, 6, 23, 0.72)"
              maskStrokeColor="#38bdf8"
              maskStrokeWidth={2}
              style={{
                backgroundColor: '#0b1120',
                border: '1px solid #1e293b',
                borderRadius: 10,
              }}
            />
          </ReactFlow>
        </div>
      </main>

      <RightPanel
        collapsed={rightPanelCollapsed}
        activeTab={rightPanelTab}
        onToggleCollapse={handleToggleRightCollapse}
        onChangeTab={setRightPanelTab}
        allFiles={allFiles}
        selectedFile={selectedFile}
        selectedPriority={selectedFile ? priorities[selectedFile.path] || null : null}
        selectedThread={selectedThread}
        threads={workspace?.meta.threads || []}
        onSelectFile={handleSidebarSelectFile}
        onOpenFile={handleOpenFileModal}
        onChangePriority={handleChangePriority}
        onParkSelected={handleParkSelected}
        onCreateThread={handleCreateThread}
        onUpdateThread={handleUpdateThread}
        onDeleteThread={handleDeleteThread}
        parkingItems={parkingLot}
        parkingInitialFile={parkingInitialFile ?? selectedFilePath}
        openParkingCount={openParkingCount}
        onCreateParking={handleCreateParking}
        onUpdateParking={handleUpdateParking}
        onDeleteParking={handleDeleteParking}
      />

      {openedFile && (
        <MaterialViewerModal
          file={openedFile}
          onClose={() => setOpenedFilePath(null)}
          onSaved={loadWorkspace}
        />
      )}
    </div>
  );
}
