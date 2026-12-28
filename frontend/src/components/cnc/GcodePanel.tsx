import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code,
  Download,
  FileUp,
  Maximize,
  Sparkles,
} from 'lucide-react';
import { SAMPLE_GCODE_LIBRARY } from '../../lib/gcode';
import { useCncStore } from '../../store/useCncStore';

export const GcodePanel: React.FC = () => {
  const {
    gcodeText,
    fileName,
    program,
    telemetry,
    setGcodeContent,
    loadSampleGcode,
    autoFitGcode,
    notify,
  } = useCncStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(gcodeText);

  const handleFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['gcode', 'nc', 'ngc', 'tap', 'txt', 'cnc'].includes(ext)) {
      notify('warning', 'Unsupported File Type', 'Upload .gcode, .nc, .ngc, .tap, or .txt files.');
      return;
    }
    const text = await file.text();
    setGcodeContent(text, file.name);
    setDraftText(text);
    setEditing(false);
    notify('success', `Loaded ${file.name}`, `${text.split(/\r?\n/).length} lines parsed.`);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  };

  const handleDownloadGcode = () => {
    const blob = new Blob([gcodeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'cnc_job.gcode';
    a.click();
    URL.revokeObjectURL(url);
  };

  const lines = gcodeText.split(/\r?\n/);

  return (
    <div className="apple-card rounded-3xl p-5 space-y-4">
      {/* Header + Upload Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#1D1D1F]">
            G-Code Program &amp; Upload
          </h2>
          <p className="text-[11px] text-[#86868B] truncate max-w-xs">
            Active: <span className="font-mono text-[#1D1D1F]">{fileName}</span> ·{' '}
            {program.totalLines} lines · {program.drawDistanceMm.toFixed(1)} mm draw
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".gcode,.nc,.ngc,.tap,.txt,.cnc"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0077ED] transition-colors"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Upload G-Code</span>
          </button>

          <button
            type="button"
            onClick={autoFitGcode}
            title="Scale & center G-code inside work area"
            className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.03]"
          >
            <Maximize className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>Auto-Fit</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!editing) setDraftText(gcodeText);
              else setGcodeContent(draftText, fileName);
              setEditing((v) => !v);
            }}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              editing
                ? 'bg-[#34C759] text-white border-[#34C759]'
                : 'bg-white border-black/10 text-[#1D1D1F] hover:bg-black/[0.03]'
            }`}
          >
            <Code className="h-3.5 w-3.5" />
            <span>{editing ? 'Apply Edits' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadGcode}
            title="Download G-Code"
            className="rounded-full border border-black/10 bg-white p-1.5 text-[#6E6E73] hover:text-[#1D1D1F]"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border border-dashed px-4 py-3 text-center transition-all ${
          dragActive
            ? 'border-[#0071E3] bg-[#0071E3]/[0.06]'
            : 'border-black/15 bg-[#F5F5F7]/70 hover:bg-[#F5F5F7]'
        }`}
      >
        <p className="text-xs font-medium text-[#1D1D1F]">
          Drop a <span className="font-mono">.gcode</span>, <span className="font-mono">.nc</span>, or{' '}
          <span className="font-mono">.ngc</span> file here, or click to browse
        </p>
      </div>

      {/* Sample Designs */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#86868B]">
          <Sparkles className="h-3 w-3 text-[#0071E3]" />
          <span>Built-In Sample Programs</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SAMPLE_GCODE_LIBRARY.map((sample) => {
            const active = fileName === `${sample.id}.gcode`;
            return (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  loadSampleGcode(sample.id);
                  setEditing(false);
                }}
                className={`rounded-2xl p-2.5 text-left border transition-all ${
                  active
                    ? 'border-[#0071E3] bg-[#0071E3]/[0.06]'
                    : 'border-black/[0.06] bg-[#F5F5F7] hover:bg-black/[0.05]'
                }`}
              >
                <div className="text-[11px] font-semibold text-[#1D1D1F] truncate">
                  {sample.name}
                </div>
                <div className="text-[10px] text-[#86868B] mt-0.5 truncate">
                  {sample.dimensionsMm}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Validation Status */}
      {program.errors.length > 0 ? (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{program.errors[0]}</span>
        </div>
      ) : program.warnings.length > 0 ? (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>{program.warnings[0]}</span>
          </div>
          <button
            type="button"
            onClick={autoFitGcode}
            className="shrink-0 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
          >
            Auto-Fit
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2 text-[11px] text-emerald-800 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Valid G-Code inside bed limits
          </span>
          <span className="font-mono text-[10px] tabular-nums">
            Bounds: ({program.bounds.minX.toFixed(1)}, {program.bounds.minY.toFixed(1)}) → (
            {program.bounds.maxX.toFixed(1)}, {program.bounds.maxY.toFixed(1)}) mm · ~
            {Math.round(program.estimatedDurationSec)}s
          </span>
        </div>
      )}

      {/* Code Viewer / Editor */}
      {editing ? (
        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          spellCheck={false}
          className="w-full h-52 rounded-2xl bg-[#1D1D1F] text-zinc-100 p-3.5 font-mono text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
        />
      ) : (
        <div className="h-52 overflow-y-auto rounded-2xl bg-[#F5F5F7] border border-black/[0.05] p-2.5 font-mono text-[11px] space-y-0.5">
          {lines.map((line, idx) => {
            const lineNum = idx + 1;
            const isActive =
              (telemetry.status === 'RUNNING' || telemetry.status === 'PAUSED') &&
              telemetry.activeLineNumber === lineNum;
            return (
              <div
                key={idx}
                className={`flex gap-3 rounded-lg px-2 py-0.5 ${
                  isActive
                    ? 'bg-[#0071E3] text-white font-semibold'
                    : 'text-[#1D1D1F]'
                }`}
              >
                <span
                  className={`w-7 text-right shrink-0 select-none tabular-nums ${
                    isActive ? 'text-white/75' : 'text-[#86868B]'
                  }`}
                >
                  {lineNum}
                </span>
                <span className="whitespace-pre-wrap break-all">
                  {line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
