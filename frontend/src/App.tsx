import React, { useEffect } from 'react';
import { useStudioStore } from './store/useStudioStore';
import { StudioShell } from './components/layout/StudioShell';
import { OnboardingModal, ShortcutsModal } from './components/layout/Modals';
import { OverviewSection } from './components/overview/OverviewSection';
import { NewProjectSection } from './components/projects/NewProjectSection';
import { ProjectHistorySection } from './components/projects/ProjectHistorySection';
import { FileUploadSection } from './components/upload/FileUploadSection';
import { PcbAnalysisSection } from './components/analysis/PcbAnalysisSection';
import { LayerManagerSection } from './components/layers/LayerManagerSection';
import { PcbEditorSection } from './components/editor/PcbEditorSection';
import { ToolpathGeneratorSection } from './components/toolpath/ToolpathGeneratorSection';
import { GcodeViewerSection } from './components/gcode/GcodeViewerSection';
import { MachineControlSection } from './components/machine/MachineControlSection';
import { MachineMonitoringSection } from './components/machine/MachineMonitoringSection';
import { SettingsSection } from './components/settings/SettingsSection';
import type { DashboardSection } from './types/pcb';

const SECTION_KEYS: DashboardSection[] = [
  'overview',
  'new_project',
  'upload',
  'analysis',
  'layers',
  'editor',
  'toolpath',
  'gcode',
  'machine_control',
];

export function App() {
  const { activeSection, setActiveSection, bootstrap } = useStudioStore();

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }
      const num = parseInt(e.key, 10);
      if (!e.ctrlKey && !e.metaKey && !e.altKey && num >= 1 && num <= 9) {
        const target = SECTION_KEYS[num - 1];
        if (target) setActiveSection(target);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveSection]);

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return <OverviewSection />;
      case 'new_project':
        return <NewProjectSection />;
      case 'upload':
        return <FileUploadSection />;
      case 'analysis':
        return <PcbAnalysisSection />;
      case 'layers':
        return <LayerManagerSection />;
      case 'editor':
        return <PcbEditorSection />;
      case 'toolpath':
        return <ToolpathGeneratorSection />;
      case 'gcode':
        return <GcodeViewerSection />;
      case 'machine_control':
        return <MachineControlSection />;
      case 'monitoring':
        return <MachineMonitoringSection />;
      case 'history':
        return <ProjectHistorySection />;
      case 'settings':
        return <SettingsSection />;
      default:
        return <OverviewSection />;
    }
  };

  return (
    <StudioShell>
      {renderSection()}
      <OnboardingModal />
      <ShortcutsModal />
    </StudioShell>
  );
}

export default App;
