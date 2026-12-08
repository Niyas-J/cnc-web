import type {
  GCodeResult,
  HistoryItem,
  MachineProfile,
  PCBGeometry,
  PCBProject,
  ToolpathConfig,
  ToolpathResult,
} from '../types/pcb';

const API_BASE = '';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      msg = parsed.detail || text;
    } catch {
      // ignore
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>('/api/health'),

  listProjects: () => request<PCBProject[]>('/api/projects'),
  createProject: (name: string, description: string, machine_profile_id: string) =>
    request<PCBProject>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description, machine_profile_id }),
    }),
  getProject: (id: string) => request<PCBProject>(`/api/projects/${id}`),
  updateProject: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      machine_profile_id?: string;
      geometry?: PCBGeometry;
      last_gcode?: string;
      status?: string;
    }
  ) =>
    request<PCBProject>(`/api/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  duplicateProject: (id: string) =>
    request<PCBProject>(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  uploadFiles: (projectId: string, files: File[], onProgress?: (pct: number) => void): Promise<PCBProject> => {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      files.forEach((f) => form.append('files', f));
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/projects/${projectId}/upload`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.detail || xhr.statusText));
          } catch {
            reject(new Error(xhr.statusText || 'Upload failed'));
          }
        }
      };
      xhr.onerror = () => reject(new Error('Network error during file upload'));
      xhr.send(form);
    });
  },

  loadSample: (projectId: string, sampleId: '555_blinker_gerber' | 'breakout_svg' | 'etch_test_png') =>
    request<PCBProject>(`/api/projects/${projectId}/load-sample/${sampleId}`, { method: 'POST' }),

  reparseImage: (
    projectId: string,
    fileId: string,
    opts: {
      threshold: number;
      use_adaptive: boolean;
      invert: boolean;
      denoise_kernel: number;
      dpi: number;
      target_width_mm?: number | null;
      extract_centerlines: boolean;
    }
  ) =>
    request<PCBProject>(`/api/projects/${projectId}/files/${fileId}/reparse-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    }),

  reparsePdf: (
    projectId: string,
    fileId: string,
    opts: {
      page_number: number;
      prefer_vectors: boolean;
      raster_dpi: number;
      threshold: number;
      invert: boolean;
    }
  ) =>
    request<PCBProject>(`/api/projects/${projectId}/files/${fileId}/reparse-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    }),

  reparseStl: (
    projectId: string,
    fileId: string,
    opts: {
      projection_axis: 'z_top' | 'z_bottom' | 'x_side' | 'y_side';
      extract_mode: 'silhouette' | 'top_surface_edges' | 'z_slice';
      slice_z_mm?: number | null;
    }
  ) =>
    request<PCBProject>(`/api/projects/${projectId}/files/${fileId}/reparse-stl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    }),

  updateLayer: (
    projectId: string,
    layerId: string,
    payload: { role?: string; visible?: boolean; color?: string; name?: string }
  ) =>
    request<PCBProject>(`/api/projects/${projectId}/layers/${layerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  normalizeOrigin: (projectId: string, marginX = 0, marginY = 0) =>
    request<PCBProject>(`/api/projects/${projectId}/geometry/normalize?margin_x=${marginX}&margin_y=${marginY}`, {
      method: 'POST',
    }),

  generateToolpath: (projectId: string, config: ToolpathConfig) =>
    request<ToolpathResult>(`/api/cam/toolpath/${projectId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }),

  generateGcode: (toolpath: ToolpathResult, config: ToolpathConfig, units: 'mm' | 'inch' = 'mm', positioning: 'absolute' | 'relative' = 'absolute') =>
    request<GCodeResult>('/api/cam/gcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolpath, config, units, positioning }),
    }),

  validateGcode: (gcode: string, machine_profile_id: string) =>
    request<{
      valid: boolean;
      move_count: number;
      errors: Array<{ line: number; message: string }>;
      warnings: Array<{ line: number; message: string }>;
    }>('/api/cam/validate-gcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gcode, machine_profile_id }),
    }),

  listMachineProfiles: () => request<MachineProfile[]>('/api/machine-profiles'),
  saveMachineProfile: (profile: MachineProfile) =>
    request<MachineProfile>('/api/machine-profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    }),

  getSettings: () => request<Record<string, any>>('/api/settings'),
  updateSettings: (payload: Record<string, any>) =>
    request<Record<string, any>>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getHistory: () => request<HistoryItem[]>('/api/history'),
};
