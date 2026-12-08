import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  FileCode,
  FileImage,
  FileUp,
  RefreshCw,
  Sliders,
  UploadCloud,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';
import type { FileClassification, LayerRole } from '../../types/pcb';

const ROLE_OPTIONS: Array<{ value: LayerRole; label: string }> = [
  { value: 'top_copper', label: 'Top Copper' },
  { value: 'bottom_copper', label: 'Bottom Copper' },
  { value: 'top_soldermask', label: 'Top Solder Mask' },
  { value: 'bottom_soldermask', label: 'Bottom Solder Mask' },
  { value: 'top_silkscreen', label: 'Top Silkscreen' },
  { value: 'bottom_silkscreen', label: 'Bottom Silkscreen' },
  { value: 'board_outline', label: 'Board Outline' },
  { value: 'drill', label: 'Drill File' },
  { value: 'vector_art', label: 'Vector CAD' },
  { value: 'image_trace', label: 'Raster Image Trace' },
  { value: 'stl_projection', label: 'STL 3D Projection' },
  { value: 'unknown', label: 'Unassigned' },
];

export const FileUploadSection: React.FC = () => {
  const {
    currentProject,
    createNewProject,
    setCurrentProjectData,
    setToolpathConfig,
    setToolpathResult,
    setGcodeResult,
    setActiveSection,
    notify,
  } = useStudioStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Format-specific interactive tuning states
  const [imgThreshold, setImgThreshold] = useState(128);
  const [imgInvert, setImgInvert] = useState(false);
  const [imgAdaptive, setImgAdaptive] = useState(false);
  const [imgDpi, setImgDpi] = useState(300);
  const [imgTargetWidth, setImgTargetWidth] = useState<string>('');
  const [imgCenterlines, setImgCenterlines] = useState(true);

  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPreferVec, setPdfPreferVec] = useState(true);
  const [pdfDpi, setPdfDpi] = useState(300);

  const [stlAxis, setStlAxis] = useState<'z_top' | 'z_bottom' | 'x_side' | 'y_side'>('z_top');
  const [stlMode, setStlMode] = useState<'top_surface_edges' | 'silhouette' | 'z_slice'>('top_surface_edges');
  const [stlSliceZ, setStlSliceZ] = useState<string>('1.0');

  const ensureProject = async () => {
    if (currentProject) return currentProject;
    return createNewProject('Untitled PCB Project', 'Auto-created on file upload', 'arduino-nano-pen');
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setErrorMsg(null);
    setProcessing(true);
    setUploadPct(0);
    try {
      const proj = await ensureProject();
      const updated = await api.uploadFiles(proj.id, files, (pct) => setUploadPct(pct));
      setCurrentProjectData(updated);
      notify(
        'success',
        'Files Classified & Parsed',
        `Detected ${updated.layer_count} layer(s), ${updated.pcb_width.toFixed(1)} × ${updated.pcb_height.toFixed(1)} mm.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Upload failed');
      notify('error', 'Upload Failed', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleSample = async (sampleId: '555_blinker_gerber' | 'breakout_svg' | 'etch_test_png') => {
    setProcessing(true);
    setErrorMsg(null);
    try {
      const proj = await ensureProject();
      const updated = await api.loadSample(proj.id, sampleId);
      setCurrentProjectData(updated);
      notify('success', 'Sample Loaded', 'Sample PCB parsed and analysed.');
    } catch (err: any) {
      setErrorMsg(err.message);
      notify('error', 'Sample Error', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleRoleChange = async (fileId: string, role: LayerRole) => {
    if (!currentProject) return;
    try {
      const updated = await api.updateLayer(currentProject.id, fileId, { role });
      setCurrentProjectData(updated);
      notify('success', 'Layer Role Updated', `Reclassified layer as ${role.replace('_', ' ')}`);
    } catch (err: any) {
      notify('error', 'Reclassification Failed', err.message);
    }
  };

  const handleReparseImage = async (f: FileClassification) => {
    if (!currentProject) return;
    setProcessing(true);
    try {
      const updated = await api.reparseImage(currentProject.id, f.file_id, {
        threshold: imgThreshold,
        use_adaptive: imgAdaptive,
        invert: imgInvert,
        denoise_kernel: 3,
        dpi: imgDpi,
        target_width_mm: imgTargetWidth ? parseFloat(imgTargetWidth) : null,
        extract_centerlines: imgCenterlines,
      });
      setCurrentProjectData(updated);
      notify('success', 'Image Re-extracted', 'Updated PCB geometry from raster threshold settings.');
    } catch (err: any) {
      notify('error', 'Image Extraction Error', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleReparsePdf = async (f: FileClassification) => {
    if (!currentProject) return;
    setProcessing(true);
    try {
      const updated = await api.reparsePdf(currentProject.id, f.file_id, {
        page_number: pdfPage,
        prefer_vectors: pdfPreferVec,
        raster_dpi: pdfDpi,
        threshold: 128,
        invert: false,
      });
      setCurrentProjectData(updated);
      notify('success', 'PDF Re-extracted', `Processed page ${pdfPage}.`);
    } catch (err: any) {
      notify('error', 'PDF Extraction Error', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleReparseStl = async (f: FileClassification) => {
    if (!currentProject) return;
    setProcessing(true);
    try {
      const updated = await api.reparseStl(currentProject.id, f.file_id, {
        projection_axis: stlAxis,
        extract_mode: stlMode,
        slice_z_mm: stlMode === 'z_slice' ? parseFloat(stlSliceZ || '1') : null,
      });
      setCurrentProjectData(updated);
      notify('success', 'STL Projection Updated', `Extracted ${stlMode} along ${stlAxis}.`);
    } catch (err: any) {
      notify('error', 'STL Extraction Error', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const files = currentProject?.files || [];
  const rasterFiles = files.filter((f) => f.detected_format === 'png' || f.detected_format === 'jpg');
  const pdfFiles = files.filter((f) => f.detected_format === 'pdf');
  const stlFiles = files.filter((f) => f.detected_format === 'stl');

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files) handleFiles(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition-all bg-white ${
          dragging ? 'border-emerald-500 bg-emerald-50/40' : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          accept=".gbr,.ger,.gtl,.gbl,.gto,.gbo,.gts,.gbs,.gm1,.gko,.drl,.xln,.zip,.png,.jpg,.jpeg,.pdf,.svg,.dxf,.stl"
          onChange={(e) => {
            if (e.target.files) handleFiles(e.target.files);
          }}
        />
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200">
          <UploadCloud className="h-6 w-6" />
        </div>
        <h2 className="mt-3 text-base font-bold text-slate-900">
          Drag & drop PCB design files or Gerber ZIP archives
        </h2>
        <p className="mt-1 text-xs text-slate-500 max-w-xl mx-auto">
          Supports Gerber (.gbr, .gtl, .gbl, .gko, .gts, .gbs, .gto, .gbo), Gerber ZIPs, Excellon (.drl, .xln),
          SVG, DXF, PDF, PNG, JPG, and STL 3D meshes.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={processing}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileUp className="h-4 w-4" />
            <span>Select Files from Computer</span>
          </button>
          <button
            type="button"
            onClick={() => handleSample('555_blinker_gerber')}
            disabled={processing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileArchive className="h-3.5 w-3.5 text-emerald-600" />
            <span>Sample: 555 Gerber ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => handleSample('breakout_svg')}
            disabled={processing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileCode className="h-3.5 w-3.5 text-teal-600" />
            <span>Sample: SVG Breakout</span>
          </button>
          <button
            type="button"
            onClick={() => handleSample('etch_test_png')}
            disabled={processing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileImage className="h-3.5 w-3.5 text-blue-600" />
            <span>Sample: PNG Etch Test</span>
          </button>
        </div>

        {(processing || uploadPct > 0) && (
          <div className="mt-5 max-w-md mx-auto">
            <div className="flex justify-between text-[11px] font-medium text-slate-600 mb-1">
              <span>{processing ? 'Uploading & running PCB geometry engine...' : 'Upload complete'}</span>
              <span>{uploadPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-200"
                style={{ width: `${processing ? Math.max(uploadPct, 65) : uploadPct}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 max-w-xl mx-auto rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Classification Results Table */}
      {files.length > 0 && currentProject && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <div className="font-bold text-emerald-900 text-sm">
              Ready! Detected {currentProject.layer_count} layer(s) ({currentProject.pcb_width.toFixed(1)} ×{' '}
              {currentProject.pcb_height.toFixed(1)} mm)
            </div>
            <div className="text-emerald-800 mt-0.5">
              Next step: Inspect the board report & preview, or jump straight to Pen Plot simulation.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setActiveSection('analysis')}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Step 2: Inspect & Verify →
            </button>
            <button
              onClick={async () => {
                try {
                  setProcessing(true);
                  const cfg = {
                    mode: 'pcb_drawing' as const,
                    machine_profile_id: currentProject.machine_profile_id || 'arduino-nano-pen',
                    included_layers: [],
                    tool_diameter: 0.4,
                    tool_type: 'pen_marker' as const,
                    draw_speed: 600,
                    travel_speed: 1200,
                    safe_z: 5.0,
                    working_z: 0.0,
                    step_over: 0.2,
                    cutting_depth: 0.1,
                    passes: 1,
                    origin_x: 5.0,
                    origin_y: 5.0,
                    target_width: null,
                    target_height: null,
                    fill_pads: true,
                    outline_tabs: false,
                    z_control_mode: 'servo' as const,
                    servo_up_angle: 90,
                    servo_down_angle: 30,
                  };
                  setToolpathConfig(cfg);
                  const tp = await api.generateToolpath(currentProject.id, cfg);
                  setToolpathResult(tp);
                  const gc = await api.generateGcode(tp, cfg, 'mm', 'absolute');
                  setGcodeResult(gc);
                  setActiveSection('gcode');
                  notify('success', 'Express Pen Plot Ready', 'Generated toolpaths and G-code for simulation.');
                } catch (err: any) {
                  notify('error', 'Express conversion failed', err.message);
                } finally {
                  setProcessing(false);
                }
              }}
              className="rounded-xl border border-emerald-600 bg-white px-4 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              Express Pen Plot →
            </button>
          </div>
        </div>
      )}

      {files.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Detected Files & Automatic Layer Classification</h3>
              <p className="text-xs text-slate-500">
                Verify detected formats and reassign any layer role manually if needed.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setActiveSection('analysis')}
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                View Analysis Report
              </button>
              <button
                onClick={() => setActiveSection('editor')}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Open PCB Editor
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400">
                  <th className="pb-2.5 font-semibold">File Name</th>
                  <th className="pb-2.5 font-semibold">Format</th>
                  <th className="pb-2.5 font-semibold">Size</th>
                  <th className="pb-2.5 font-semibold">Assigned Layer Role</th>
                  <th className="pb-2.5 font-semibold">Confidence</th>
                  <th className="pb-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {files.map((f) => (
                  <tr key={f.file_id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-medium text-slate-900">
                      <div>{f.file_name}</div>
                      <div className="text-[10px] font-mono text-slate-400">SHA256: {f.sha256.slice(0, 12)}...</div>
                    </td>
                    <td className="py-2.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono uppercase text-[11px] text-slate-700">
                        {f.detected_format}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-slate-600">{(f.size_bytes / 1024).toFixed(1)} KB</td>
                    <td className="py-2.5">
                      <select
                        value={f.suggested_role}
                        onChange={(e) => handleRoleChange(f.file_id, e.target.value as LayerRole)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none"
                      >
                        {ROLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 font-semibold text-slate-700">{Math.round(f.confidence * 100)}%</td>
                    <td className="py-2.5">
                      {f.status === 'parsed' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="h-3 w-3" /> Parsed
                        </span>
                      ) : f.status === 'warning' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                          <AlertTriangle className="h-3 w-3" /> Verify
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 border border-red-200">
                          Error
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Raster Image Reconstruction Controls */}
      {rasterFiles.map((f) => (
        <div key={f.file_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Raster PCB Reconstruction & Verification — {f.file_name}
              </h3>
            </div>
            <button
              onClick={() => handleReparseImage(f)}
              disabled={processing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-extract Traces</span>
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Threshold ({imgThreshold})</label>
                <input
                  type="range"
                  min={20}
                  max={240}
                  value={imgThreshold}
                  onChange={(e) => setImgThreshold(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assumed DPI</label>
                <input
                  type="number"
                  value={imgDpi}
                  onChange={(e) => setImgDpi(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Width (mm, opt.)</label>
                <input
                  type="number"
                  placeholder="Auto from DPI"
                  value={imgTargetWidth}
                  onChange={(e) => setImgTargetWidth(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <label className="flex items-center gap-2 pt-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={imgInvert}
                  onChange={(e) => setImgInvert(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Invert (Light traces on dark bg)</span>
              </label>
              <label className="flex items-center gap-2 pt-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={imgAdaptive}
                  onChange={(e) => setImgAdaptive(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Adaptive Threshold</span>
              </label>
              <label className="flex items-center gap-2 pt-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={imgCenterlines}
                  onChange={(e) => setImgCenterlines(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Extract Centerlines</span>
              </label>
            </div>
            {f.metadata?.threshold_preview_b64 && (
              <div className="rounded-xl border border-slate-200 bg-slate-900 p-2 text-center">
                <div className="text-[10px] text-slate-300 mb-1">Extracted Binary Copper Mask</div>
                <img
                  src={`data:image/png;base64,${f.metadata.threshold_preview_b64}`}
                  alt="Threshold mask"
                  className="max-h-36 mx-auto rounded"
                />
              </div>
            )}
          </div>
        </div>
      ))}

      {/* PDF Page & Vector Controls */}
      {pdfFiles.map((f) => (
        <div key={f.file_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              PDF Extraction Options — {f.file_name} ({f.metadata?.page_count || 1} page(s))
            </h3>
            <button
              onClick={() => handleReparsePdf(f)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Apply PDF Settings
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <label className="font-semibold text-slate-700 mr-2">Page:</label>
              <input
                type="number"
                min={1}
                max={f.metadata?.page_count || 1}
                value={pdfPage}
                onChange={(e) => setPdfPage(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-300 px-2 py-1"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 mr-2">Raster Fallback DPI:</label>
              <input
                type="number"
                value={pdfDpi}
                onChange={(e) => setPdfDpi(Number(e.target.value))}
                className="w-24 rounded-lg border border-slate-300 px-2 py-1"
              />
            </div>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={pdfPreferVec}
                onChange={(e) => setPdfPreferVec(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>Prefer Native Vector Geometry</span>
            </label>
          </div>
        </div>
      ))}

      {/* STL Projection Controls */}
      {stlFiles.map((f) => (
        <div key={f.file_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">STL 3D Mesh Projection — {f.file_name}</h3>
              <p className="text-xs text-amber-700">
                3D meshes ({f.metadata?.triangle_count || 0} triangles, {f.metadata?.mesh_size_x_mm}×
                {f.metadata?.mesh_size_y_mm}×{f.metadata?.mesh_size_z_mm} mm) are projected deterministically; verify before manufacturing.
              </p>
            </div>
            <button
              onClick={() => handleReparseStl(f)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Project Selected Surface
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <label className="font-semibold text-slate-700 mr-2">Projection View:</label>
              <select
                value={stlAxis}
                onChange={(e) => setStlAxis(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-2.5 py-1"
              >
                <option value="z_top">Top Orthographic (+Z)</option>
                <option value="z_bottom">Bottom Orthographic (-Z)</option>
                <option value="x_side">Side (+X)</option>
                <option value="y_side">Front (+Y)</option>
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-700 mr-2">Surface Mode:</label>
              <select
                value={stlMode}
                onChange={(e) => setStlMode(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-2.5 py-1"
              >
                <option value="top_surface_edges">Upward Surface Edges</option>
                <option value="silhouette">Full Outer Silhouette</option>
                <option value="z_slice">Horizontal Z-Slice</option>
              </select>
            </div>
            {stlMode === 'z_slice' && (
              <div>
                <label className="font-semibold text-slate-700 mr-2">Slice Z (mm):</label>
                <input
                  type="number"
                  step="0.1"
                  value={stlSliceZ}
                  onChange={(e) => setStlSliceZ(e.target.value)}
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1"
                />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
