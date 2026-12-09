import { useCallback, useEffect, useMemo, useState } from 'react';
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
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { api } from './api';
import { MaterialNode, type MaterialFlowNode } from './components/MaterialNode';
import { SidebarTree } from './components/SidebarTree';
import { ConnectionInspector } from './components/ConnectionInspector';
import { MaterialViewerModal } from './components/MaterialViewerModal';
import {
  THREAD_COLORS,
  type ThreadLink,
  type WorkspaceEntry,
  type WorkspaceFile,
  type WorkspacePayload,
} from './types';

const nodeTypes = { material: MaterialNode };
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<MaterialFlowNode>([]);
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

  const visibleFiles = useMemo(() => {
    if (!workspace) return [];
    if (activeBoard === '') return allFiles;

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
    return [...directFiles, ...pinnedFiles];
  }, [workspace, activeBoard, allFiles, pinnedInActiveBoard, fileMap]);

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

    const nextNodes: MaterialFlowNode[] = displayedFiles.map((file, idx) => {
      const savedPos = boardPositions[file.path];
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const pos = savedPos || { x: 80 + col * 240, y: 90 + row * 150 };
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
          isPinnedExternal,
          incomingCount: incomingMap.get(file.path) || 0,
          outgoingCount: outgoingMap.get(file.path) || 0,
          onOpen: (p: string) => setOpenedFilePath(p),
          onUnpin: isPinnedExternal ? (p: string) => void handleUnpin(p) : undefined,
        },
      };
    });

    const filteredThreads = threads.filter(
      (t) => displayedSet.has(t.sourcePath) && displayedSet.has(t.targetPath)
    );
    const animateAll = filteredThreads.length <= 25;

    const nextEdges: Edge[] = filteredThreads.map((t) => ({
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

    setNodes(nextNodes);
    setEdges(nextEdges);
  }, [
    workspace,
    activeBoard,
    displayedFiles,
    selectedFilePath,
    selectedThreadId,
    handleUnpin,
    setNodes,
    setEdges,
  ]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<MaterialFlowNode>[]) => {
      onNodesChange(changes);
    },
    [onNodesChange]
  );

  const handleNodeDragStop = useCallback(
    async (_: unknown, node: MaterialFlowNode) => {
      await api.savePositions(activeBoard, {
        [node.id]: node.position,
      });
      await loadWorkspace();
    },
    [activeBoard, loadWorkspace]
  );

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

  const handleSelectFile = useCallback((filePath: string) => {
    setSelectedFilePath(filePath);
    setSelectedThreadId(null);
  }, []);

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
        onSelectBoard={(folderPath) => {
          setActiveBoard(folderPath);
          setNodeLimit(INITIAL_NODE_LIMIT);
          setSelectedThreadId(null);
        }}
        onSelectFile={handleSelectFile}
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
              title="Label otomatis saat kamu menarik benang antar kartu"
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
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={handleNodeDragStop}
            onConnect={handleConnect}
            onNodeClick={(_, node) => handleSelectFile(node.id)}
            onNodeDoubleClick={(_, node) => setOpenedFilePath(node.id)}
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
              nodeColor="#3b82f6"
              maskColor="rgba(15, 23, 42, 0.75)"
              style={{ backgroundColor: '#0f172a' }}
            />
          </ReactFlow>
        </div>
      </main>

      <ConnectionInspector
        allFiles={allFiles}
        selectedFile={selectedFile}
        selectedThread={selectedThread}
        threads={workspace?.meta.threads || []}
        onSelectFile={handleSelectFile}
        onOpenFile={(p) => setOpenedFilePath(p)}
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
    </div>
  );
}
