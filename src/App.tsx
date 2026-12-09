import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import { LayoutGrid, StickyNote } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { api } from './api';
import { MaterialNode, type MaterialFlowNode } from './components/MaterialNode';
import { ThreadStubNode, type ThreadStubFlowNode } from './components/ThreadStubNode';
import { SidebarTree } from './components/SidebarTree';
import { ConnectionInspector } from './components/ConnectionInspector';
import { MaterialViewerModal } from './components/MaterialViewerModal';
import { ParkingLotModal } from './components/ParkingLotModal';
import {
  THREAD_COLORS,
  type PriorityLevel,
  type ThreadLink,
  type WorkspaceEntry,
  type WorkspaceFile,
  type WorkspacePayload,
} from './types';

type PriorityFilter = 'all' | 'hide-nice' | PriorityLevel;
type AppNode = MaterialFlowNode | ThreadStubFlowNode;

const nodeTypes = { material: MaterialNode, threadStub: ThreadStubNode };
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
  const [parkingOpen, setParkingOpen] = useState(false);
  const [parkingInitialFile, setParkingInitialFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<AppNode, Edge> | null>(
    null
  );
  const pendingFocusPathRef = useRef<string | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<AppNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const loadWorkspace = useCallback(async () => {
    try {
      const data = await api.getWorkspace();
      setWorkspace(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat workspace lokal');
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();

    const events = new EventSource('/api/workspace/events');
    const onWorkspaceChanged = () => {
      void loadWorkspace();
    };
    events.addEventListener('workspace-changed', onWorkspaceChanged);

    const onWindowFocus = () => {
      void loadWorkspace();
    };
    window.addEventListener('focus', onWindowFocus);

    return () => {
      events.removeEventListener('workspace-changed', onWorkspaceChanged);
      events.close();
      window.removeEventListener('focus', onWindowFocus);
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

  const displayedFiles = useMemo(() => {
    const sliced = visibleFiles.slice(0, nodeLimit);
    if (!selectedFilePath) return sliced;

    const alreadyIncluded = sliced.some((f) => f.path === selectedFilePath);
    if (alreadyIncluded) return sliced;

    const selected = visibleFiles.find((f) => f.path === selectedFilePath);
    return selected ? [...sliced, selected] : sliced;
  }, [visibleFiles, nodeLimit, selectedFilePath]);

  const handleUnpin = useCallback(
    async (itemPath: string) => {
      await api.togglePin(activeBoard, itemPath, false);
      await loadWorkspace();
    },
    [activeBoard, loadWorkspace]
  );

  useEffect(() => {
    if (!workspace) return;

    const boardPositions = workspace.meta.positions[activeBoard] || {};
    const threads = workspace.meta.threads;
    const displayedSet = new Set(displayedFiles.map((f) => f.path));

    const incomingMap = new Map<string, number>();
    const outgoingMap = new Map<string, number>();
    for (const t of threads) {
      incomingMap.set(t.targetPath, (incomingMap.get(t.targetPath) || 0) + 1);
      outgoingMap.set(t.sourcePath, (outgoingMap.get(t.sourcePath) || 0) + 1);
    }

    const nodePosMap = new Map<string, { x: number; y: number }>();
    const materialNodes: MaterialFlowNode[] = displayedFiles.map((file, idx) => {
      const savedPos = boardPositions[file.path];
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const pos = savedPos || { x: 80 + col * 240, y: 90 + row * 150 };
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
          onOpen: (p: string) => setOpenedFilePath(p),
          onUnpin: isPinnedExternal ? (p: string) => void handleUnpin(p) : undefined,
        },
      };
    });

    const fullThreads: ThreadLink[] = [];
    const cutThreads: Array<{
      thread: ThreadLink;
      anchorPath: string;
      hiddenPath: string;
      direction: 'outgoing' | 'incoming';
    }> = [];

    for (const t of threads) {
      const hasSource = displayedSet.has(t.sourcePath);
      const hasTarget = displayedSet.has(t.targetPath);
      if (hasSource && hasTarget) {
        fullThreads.push(t);
      } else if (hasSource && fileMap.has(t.targetPath)) {
        cutThreads.push({
          thread: t,
          anchorPath: t.sourcePath,
          hiddenPath: t.targetPath,
          direction: 'outgoing',
        });
      } else if (hasTarget && fileMap.has(t.sourcePath)) {
        cutThreads.push({
          thread: t,
          anchorPath: t.targetPath,
          hiddenPath: t.sourcePath,
          direction: 'incoming',
        });
      }
    }

    const groupedStubs = new Map<string, typeof cutThreads>();
    for (const item of cutThreads) {
      const key = `${item.anchorPath}::${item.direction}`;
      const list = groupedStubs.get(key) || [];
      list.push(item);
      groupedStubs.set(key, list);
    }

    const stubNodes: ThreadStubFlowNode[] = [];
    const cutEdges: Edge[] = [];

    for (const items of groupedStubs.values()) {
      const total = items.length;
      items.forEach((item, idx) => {
        const anchorPos = nodePosMap.get(item.anchorPath) || { x: 80, y: 90 };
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
          source: isOutgoing ? item.anchorPath : stubId,
          target: isOutgoing ? stubId : item.anchorPath,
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

    const animateAll = fullThreads.length <= 25;
    const fullEdges: Edge[] = fullThreads.map((t) => ({
      id: t.id,
      source: t.sourcePath,
      target: t.targetPath,
      label: t.label,
      selected: t.id === selectedThreadId,
      animated: animateAll || t.id === selectedThreadId,
      style: { stroke: t.color, strokeWidth: t.id === selectedThreadId ? 3.5 : 2.2 },
      labelStyle: { fill: '#e2e8f0', fontSize: 11, fontWeight: 600 },
      labelBgStyle: { fill: '#0f172a', fillOpacity: 0.9 },
      labelBgPadding: [6, 3],
      markerEnd: { type: MarkerType.ArrowClosed, color: t.color },
    }));

    setNodes([...materialNodes, ...stubNodes]);
    setEdges([...fullEdges, ...cutEdges]);
  }, [
    workspace,
    activeBoard,
    displayedFiles,
    fileMap,
    priorities,
    selectedFilePath,
    selectedThreadId,
    handleUnpin,
    setNodes,
    setEdges,
  ]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<AppNode>[]) => {
      onNodesChange(changes);
    },
    [onNodesChange]
  );

  const handleNodeDragStop = useCallback(
    async (_: unknown, node: AppNode, draggedNodes?: AppNode[]) => {
      const candidates = draggedNodes && draggedNodes.length > 0 ? draggedNodes : [node];
      const moved = candidates.filter((item) => item.type === 'material');
      if (moved.length === 0) return;
      const updates: Record<string, { x: number; y: number }> = {};
      for (const item of moved) {
        updates[item.id] = item.position;
      }
      await api.savePositions(activeBoard, updates);
      await loadWorkspace();
    },
    [activeBoard, loadWorkspace]
  );

  const handleSelectionDragStop = useCallback(
    async (_: unknown, selectedNodes: AppNode[]) => {
      const moved = selectedNodes.filter((item) => item.type === 'material');
      if (moved.length === 0) return;
      const updates: Record<string, { x: number; y: number }> = {};
      for (const item of moved) {
        updates[item.id] = item.position;
      }
      await api.savePositions(activeBoard, updates);
      await loadWorkspace();
    },
    [activeBoard, loadWorkspace]
  );

  const handleAutoLayout = useCallback(async () => {
    if (!workspace || displayedFiles.length === 0) return;

    const displayedSet = new Set(displayedFiles.map((f) => f.path));
    const relevantThreads = workspace.meta.threads.filter(
      (t) => displayedSet.has(t.sourcePath) && displayedSet.has(t.targetPath)
    );

    const outgoing = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    const connectedSet = new Set<string>();

    for (const f of displayedFiles) {
      outgoing.set(f.path, []);
      inDegree.set(f.path, 0);
    }

    for (const t of relevantThreads) {
      outgoing.get(t.sourcePath)?.push(t.targetPath);
      inDegree.set(t.targetPath, (inDegree.get(t.targetPath) || 0) + 1);
      connectedSet.add(t.sourcePath);
      connectedSet.add(t.targetPath);
    }

    const connectedFiles = displayedFiles.filter((f) => connectedSet.has(f.path));
    const isolatedFiles = displayedFiles.filter((f) => !connectedSet.has(f.path));

    const layerOf = new Map<string, number>();
    const queue: string[] = [];
    for (const f of connectedFiles) {
      if ((inDegree.get(f.path) || 0) === 0) {
        layerOf.set(f.path, 0);
        queue.push(f.path);
      }
    }

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currLayer = layerOf.get(curr) || 0;
      for (const next of outgoing.get(curr) || []) {
        const nextLayer = Math.max(layerOf.get(next) ?? 0, currLayer + 1);
        layerOf.set(next, nextLayer);
        const rem = (inDegree.get(next) || 0) - 1;
        inDegree.set(next, rem);
        if (rem === 0) queue.push(next);
      }
    }

    for (const f of connectedFiles) {
      if (!layerOf.has(f.path)) {
        layerOf.set(f.path, 0);
      }
    }

    const columns = new Map<number, string[]>();
    for (const f of connectedFiles) {
      const col = layerOf.get(f.path) || 0;
      const list = columns.get(col) || [];
      list.push(f.path);
      columns.set(col, list);
    }

    const updates: Record<string, { x: number; y: number }> = {};
    let maxY = 90;

    for (const [col, ids] of Array.from(columns.entries()).sort((a, b) => a[0] - b[0])) {
      ids.forEach((id, rowIdx) => {
        const y = 90 + rowIdx * 150;
        updates[id] = { x: 80 + col * 270, y };
        if (y > maxY) maxY = y;
      });
    }

    const isolatedStartY = connectedFiles.length > 0 ? maxY + 180 : 90;
    isolatedFiles.forEach((f, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      updates[f.path] = { x: 80 + col * 240, y: isolatedStartY + row * 150 };
    });

    await api.savePositions(activeBoard, updates);
    await loadWorkspace();
    window.requestAnimationFrame(() => {
      void flowInstance?.fitView({ padding: 0.25, duration: 300 });
    });
  }, [workspace, displayedFiles, activeBoard, loadWorkspace, flowInstance]);

  const handleConnect = useCallback(
    async (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      await api.createThread({
        sourcePath: conn.source,
        targetPath: conn.target,
        label: activeBrushLabel.trim() || 'Terhubung',
        color: activeBrushColor,
      });
      await loadWorkspace();
    },
    [activeBrushColor, activeBrushLabel, loadWorkspace]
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
      setSelectedFilePath(filePath);
      setSelectedThreadId(null);
      if (focusCamera && !focusNodeById(filePath)) {
        pendingFocusPathRef.current = filePath;
      }
    },
    [focusNodeById]
  );

  const selectedFile = selectedFilePath ? fileMap.get(selectedFilePath) || null : null;
  const selectedThread: ThreadLink | null =
    selectedThreadId && workspace
      ? workspace.meta.threads.find((t) => t.id === selectedThreadId) || null
      : null;
  const openedFile = openedFilePath ? fileMap.get(openedFilePath) || null : null;

  const switchWorkspaceRoot = useCallback(async (newDir: string, copyFromCurrent = false) => {
    try {
      const data = await api.setRootDir(newDir, copyFromCurrent);
      setWorkspace(data);
      setActiveBoard('');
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

  const handlePickRootDir = useCallback(
    async (copyFromCurrent = false) => {
      try {
        const picked = await api.pickFolder();
        if (!picked.canceled && picked.path) {
          await switchWorkspaceRoot(picked.path, copyFromCurrent);
          return picked.path;
        }
        return null;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memilih folder workspace');
        return null;
      }
    },
    [switchWorkspaceRoot]
  );

  return (
    <div className="app-shell">
      <SidebarTree
        rootDir={workspace?.rootDir || '...'}
        tree={workspace?.tree || []}
        activeBoard={activeBoard}
        selectedFilePath={selectedFilePath}
        pinnedInActiveBoard={pinnedInActiveBoard}
        priorities={priorities}
        onSelectBoard={(folderPath) => {
          setActiveBoard(folderPath);
          setNodeLimit(INITIAL_NODE_LIMIT);
          setSelectedThreadId(null);
        }}
        onSelectFile={(filePath) => handleSelectFile(filePath, true)}
        onOpenFile={(filePath) => setOpenedFilePath(filePath)}
        onPickRootDir={handlePickRootDir}
        onCreateFolder={async (parentPath, name) => {
          await api.createFolder(parentPath, name);
          await loadWorkspace();
        }}
        onCreateNote={async (folderPath, name) => {
          const res = await api.saveNote({
            folderPath,
            name,
            content: `# ${name.replace(/\.[^.]+$/, '')}\n\nTulis catatan materi di sini...\n`,
          });
          await loadWorkspace();
          setSelectedFilePath(res.path);
          setOpenedFilePath(res.path);
        }}
        onRenameItem={async (oldPath, newName) => {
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
        }}
        onDeleteItem={async (itemPath) => {
          await api.deleteItem(itemPath);
          if (selectedFilePath === itemPath) setSelectedFilePath(null);
          if (openedFilePath === itemPath) setOpenedFilePath(null);
          if (activeBoard === itemPath) setActiveBoard('');
          await loadWorkspace();
        }}
        onPinToBoard={async (filePath) => {
          await api.togglePin(activeBoard, filePath, true);
          await loadWorkspace();
        }}
      />

      <main className="workspace-main">
        <header className="topbar">
          <div className="topbar-left">
            <span className="board-badge">
              {activeBoard ? `Folder: ${activeBoard}` : 'Peta Global Semua Matkul'}
            </span>
            <span className="board-stats">
              {displayedFiles.length < visibleFiles.length
                ? `${displayedFiles.length} / ${visibleFiles.length} node tampil`
                : `${visibleFiles.length} materi`}{' '}
              · {edges.length} benang terlihat
            </span>
            {visibleFiles.length > INITIAL_NODE_LIMIT && (
              <div className="node-limit-controls">
                {displayedFiles.length < visibleFiles.length && (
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
                          visibleFiles.length <= 150 ||
                          window.confirm(
                            `Tampilkan semua ${visibleFiles.length} node sekaligus? Ini mungkin terasa berat.`
                          )
                        ) {
                          setNodeLimit(visibleFiles.length);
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

          <div className="topbar-brush">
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
              onClick={() => {
                setParkingInitialFile(selectedFilePath);
                setParkingOpen(true);
              }}
              title="Buka Daftar Parkir (Parking Lot)"
            >
              <StickyNote size={12} /> Parkir ({openParkingCount})
            </button>
            <button
              type="button"
              className="mini-pill-btn topbar-layout-btn"
              onClick={() => void handleAutoLayout()}
              disabled={displayedFiles.length === 0}
              title="Rapikan posisi node secara otomatis"
            >
              <LayoutGrid size={12} /> Rapikan
            </button>
            <span className="brush-label">Warna Benang:</span>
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
            onNodeDragStop={handleNodeDragStop}
            onSelectionDragStop={handleSelectionDragStop}
            onConnect={handleConnect}
            onNodeClick={(_, node) => {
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
              if (node.type === 'material') {
                setOpenedFilePath(node.id);
              }
            }}
            onEdgeClick={(_, edge) => {
              setSelectedThreadId(edge.id);
              setSelectedFilePath(null);
            }}
            onPaneClick={() => {
              setSelectedFilePath(null);
              setSelectedThreadId(null);
            }}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} size={1.2} color="#1e293b" />
            <Controls />
            <MiniMap
              nodeColor={(n) => (n.type === 'threadStub' ? 'transparent' : '#3b82f6')}
              maskColor="rgba(15, 23, 42, 0.75)"
              style={{ backgroundColor: '#0f172a' }}
            />
          </ReactFlow>
        </div>
      </main>

      <ConnectionInspector
        allFiles={allFiles}
        selectedFile={selectedFile}
        selectedPriority={selectedFile ? priorities[selectedFile.path] || null : null}
        selectedThread={selectedThread}
        threads={workspace?.meta.threads || []}
        onSelectFile={(filePath) => handleSelectFile(filePath, true)}
        onOpenFile={(p) => setOpenedFilePath(p)}
        onChangePriority={async (filePath, priority) => {
          await api.setPriority(filePath, priority);
          await loadWorkspace();
        }}
        onParkSelected={(filePath) => {
          setParkingInitialFile(filePath);
          setParkingOpen(true);
        }}
        onCreateThread={async (payload) => {
          await api.createThread(payload);
          await loadWorkspace();
        }}
        onUpdateThread={async (id, payload) => {
          await api.updateThread(id, payload);
          await loadWorkspace();
        }}
        onDeleteThread={async (id) => {
          await api.deleteThread(id);
          if (selectedThreadId === id) setSelectedThreadId(null);
          await loadWorkspace();
        }}
      />

      {openedFile && (
        <MaterialViewerModal
          file={openedFile}
          onClose={() => setOpenedFilePath(null)}
          onSaved={loadWorkspace}
        />
      )}

      {parkingOpen && (
        <ParkingLotModal
          items={parkingLot}
          initialFilePath={parkingInitialFile}
          onClose={() => setParkingOpen(false)}
          onSelectFile={(filePath) => handleSelectFile(filePath, true)}
          onCreateItem={async (payload) => {
            await api.createParkingItem(payload);
            await loadWorkspace();
          }}
          onUpdateItem={async (id, payload) => {
            await api.updateParkingItem(id, payload);
            await loadWorkspace();
          }}
          onDeleteItem={async (id) => {
            await api.deleteParkingItem(id);
            await loadWorkspace();
          }}
        />
      )}
    </div>
  );
}
