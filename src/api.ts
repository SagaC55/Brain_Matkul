import type { ParkingItem, ParkingTag, PriorityLevel, ThreadLink, WorkspacePayload } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Permintaan gagal');
  }
  return data as T;
}

export const api = {
  getWorkspace: () => request<WorkspacePayload>('/api/workspace'),

  setRootDir: (rootDir: string, copyFromCurrent = false) =>
    request<WorkspacePayload>('/api/workspace/root', {
      method: 'POST',
      body: JSON.stringify({ rootDir, copyFromCurrent }),
    }),

  pickFolder: () =>
    request<{ canceled: boolean; path?: string }>('/api/workspace/pick-folder', {
      method: 'POST',
    }),

  createFolder: (parentPath: string, name: string) =>
    request<{ path: string }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify({ parentPath, name }),
    }),

  saveNote: (payload: { path?: string; folderPath?: string; name?: string; content: string }) =>
    request<{ path: string }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  renameItem: (oldPath: string, newName: string) =>
    request<{ oldPath: string; newPath: string }>('/api/item/rename', {
      method: 'POST',
      body: JSON.stringify({ oldPath, newName }),
    }),

  getFile: (filePath: string) =>
    request<{ path: string; kind: string; content: string | null }>(
      `/api/file?path=${encodeURIComponent(filePath)}`
    ),

  deleteItem: (itemPath: string) =>
    request<{ ok: boolean }>(`/api/item?path=${encodeURIComponent(itemPath)}`, {
      method: 'DELETE',
    }),

  savePositions: (boardPath: string, positions: Record<string, { x: number; y: number }>) =>
    request<{ ok: boolean }>('/api/meta/positions', {
      method: 'PUT',
      body: JSON.stringify({ boardPath, positions }),
    }),

  togglePin: (boardPath: string, itemPath: string, pinned: boolean) =>
    request<{ pinned: string[] }>('/api/meta/pin', {
      method: 'POST',
      body: JSON.stringify({ boardPath, itemPath, pinned }),
    }),

  createThread: (payload: {
    sourcePath: string;
    targetPath: string;
    label: string;
    color: string;
    note?: string;
  }) =>
    request<{ thread: ThreadLink }>('/api/threads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateThread: (id: string, payload: Partial<Pick<ThreadLink, 'label' | 'color' | 'note'>>) =>
    request<{ thread: ThreadLink }>(`/api/threads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteThread: (id: string) =>
    request<{ ok: boolean }>(`/api/threads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  setPriority: (filePath: string, priority: PriorityLevel | null) =>
    request<{ priorities: Record<string, PriorityLevel> }>('/api/meta/priority', {
      method: 'PUT',
      body: JSON.stringify({ filePath, priority }),
    }),

  createParkingItem: (payload: { text: string; tag: ParkingTag; filePath?: string }) =>
    request<{ item: ParkingItem }>('/api/parking', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateParkingItem: (
    id: string,
    payload: Partial<Pick<ParkingItem, 'text' | 'tag' | 'done'>>
  ) =>
    request<{ item: ParkingItem }>(`/api/parking/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteParkingItem: (id: string) =>
    request<{ ok: boolean }>(`/api/parking/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
