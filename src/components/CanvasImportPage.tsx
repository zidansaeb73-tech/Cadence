import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  Loader2,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { CanvasAssignments } from './CanvasAssignments';
import type {
  AcademicModule,
  CanvasAssignmentItem,
  ExamItem,
  TaskHistoryEntry,
  TodoTaskItem,
} from '../types';
import {
  BLANK_MODULE_TEMPLATE,
  EXTERNAL_AI_IMPORT_PROMPT,
} from '../utils/manualImport';
import {
  formatSubjectDisplayLabel,
  getGoogleColorHex,
  getModuleConnectedEcs,
  groupModuleSubjects,
  resolveSubjectClusterTitle,
} from '../utils/schedule';

export interface IngestSummary {
  modulesCount: number;
  subjectsCount?: number;
  assignmentsCount: number;
  examsCount: number;
}

interface CanvasImportPageProps {
  assignments: CanvasAssignmentItem[];
  exams: ExamItem[];
  modules: AcademicModule[];
  tasks?: TodoTaskItem[];
  taskHistory?: TaskHistoryEntry[];
  hasCustomPasted: boolean;
  isResetting: boolean;
  ingestError: string | null;
  resetNotice: string | null;
  lastSummary: IngestSummary | null;
  onImportJson: (rawJson: string) => boolean | Promise<boolean>;
  onResetForNextModule: () => Promise<void>;
  onChangeModules: (nextModules: AcademicModule[]) => void;
  onScheduleStudyBlock: (assignment: CanvasAssignmentItem) => void;
  onScheduleExamPrepBlock: (exam: ExamItem) => void;
  onAddManualAssignment: (input: {
    courseCode: string;
    courseName: string;
    title: string;
    dueAt: string | null;
    description: string;
  }) => void;
  onToggleAssignmentSubmitted: (assignmentId: string) => void;
  onUpdateAssignmentNote: (assignmentId: string, note: string) => void;
  onDeleteAssignment: (assignmentId: string) => void;
  onAddManualExam: (exam: Omit<ExamItem, 'id' | 'source'>) => void;
  onUpdateExam?: (examId: string, exam: Omit<ExamItem, 'id' | 'source'>) => void;
  onDeleteExam: (examId: string) => void;
}

export function CanvasImportPage({
  assignments,
  exams,
  modules,
  tasks = [],
  taskHistory = [],
  hasCustomPasted,
  isResetting,
  ingestError,
  resetNotice,
  lastSummary,
  onImportJson,
  onResetForNextModule,
  onChangeModules,
  onScheduleStudyBlock,
  onScheduleExamPrepBlock,
  onAddManualAssignment,
  onToggleAssignmentSubmitted,
  onUpdateAssignmentNote,
  onDeleteAssignment,
  onAddManualExam,
  onUpdateExam,
  onDeleteExam,
}: CanvasImportPageProps) {
  const [rawJson, setRawJson] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [editingClusterKey, setEditingClusterKey] = useState<string | null>(null);
  const [clusterTitleDraft, setClusterTitleDraft] = useState('');

  useEffect(() => {
    if (!copiedPrompt) return;
    const timer = window.setTimeout(() => setCopiedPrompt(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copiedPrompt]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(EXTERNAL_AI_IMPORT_PROMPT);
      setCopiedPrompt(true);
    } catch {
      setShowPromptPreview(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawJson.trim() || isResetting) return;
    const ok = await onImportJson(rawJson);
    if (ok) setRawJson('');
  };

  const handleResetClick = async () => {
    if (isResetting) return;
    setRawJson('');
    await onResetForNextModule();
  };

  return (
    <div className="space-y-4" data-testid="canvas-import-page">
      {/* Calm Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
            Canvas
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetClick}
            disabled={isResetting}
            aria-label="Reset for Next Module"
            className="h-9 sm:h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8] bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-lg hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:border-[#FECACA] dark:hover:border-[#7F1D1D] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isResetting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>{isResetting ? 'Resetting...' : 'Reset Module'}</span>
          </button>
        </div>
      </div>

      {/* Manual 2-Step JSON Importer */}
      <section
        aria-label="Manual JSON Importer"
        className="bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl p-4 sm:p-5 space-y-4"
      >
        {/* Step 1: Copy criteria prompt for external AI */}
        <div className="space-y-2 pb-3.5 border-b border-[#F0F0EE] dark:border-[#20242F]">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="text-[13px] font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                1. Format your module manual
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                Copy the prompt, paste your module manual into any free external AI, and copy its JSON output.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowPromptPreview((v) => !v)}
                data-testid="toggle-prompt-preview-btn"
                className="h-9 sm:h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] bg-[#F7F7F6] dark:bg-[#1B1F2A] border border-[#E5E5E3] dark:border-[#2C3140] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showPromptPreview ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>{showPromptPreview ? 'Hide prompt' : 'View prompt'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPrompt}
                data-testid="copy-ai-prompt-btn"
                className="h-9 sm:h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#1B1F2A] border border-[#D4D4D8] dark:border-[#343B4D] rounded-lg hover:bg-[#F7F7F6] dark:hover:bg-[#242937] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1E6F4A] dark:text-[#6EE7B7]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy prompt</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {showPromptPreview && (
            <pre
              data-testid="ai-prompt-preview"
              className="mt-2 p-3 max-h-56 overflow-y-auto text-[11px] font-mono leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E5E5E3] dark:border-[#232734] rounded-lg whitespace-pre-wrap"
            >
              {EXTERNAL_AI_IMPORT_PROMPT}
            </pre>
          )}
        </div>

        {/* Step 2: Paste JSON & import locally */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="manual-json-input"
              className="text-[13px] font-semibold text-[#18181B] dark:text-[#F4F4F5]"
            >
              2. Paste JSON output
            </label>
            <button
              type="button"
              onClick={() => setRawJson(BLANK_MODULE_TEMPLATE)}
              data-testid="load-module-example-btn"
              className="h-7 px-2.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#3F5E78] dark:text-[#8FB4D4] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Load template</span>
            </button>
          </div>

          <textarea
            id="manual-json-input"
            data-testid="manual-json-textarea"
            rows={7}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{ "modules": [ { "name": "Module Title", "targetEcs": 15, "subjects": [...] } ] }'
            className="w-full px-3.5 py-2.5 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] dark:placeholder:text-[#8B8B96] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2A2F3D] rounded-lg leading-relaxed focus:outline-none focus:bg-white dark:focus:bg-[#13161E] focus:border-[#3F5E78] transition-colors"
          />

          {ingestError && (
            <p
              role="alert"
              className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 border border-[#FECACA] dark:border-[#7F1D1D] px-3 py-2 rounded-lg"
            >
              {ingestError}
            </p>
          )}

          {lastSummary && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 text-xs text-[#1E4B35] dark:text-[#A7F3D0] bg-[#F2F7F4] dark:bg-[#172B22] border border-[#D4E6DB] dark:border-[#2B5340] px-3 py-2 rounded-lg"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lastSummary.assignmentsCount === 0 && lastSummary.examsCount === 0
                  ? `Imported ${lastSummary.modulesCount} ${
                      lastSummary.modulesCount === 1 ? 'module' : 'modules'
                    }${
                      typeof lastSummary.subjectsCount === 'number'
                        ? ` · ${lastSummary.subjectsCount} ${
                            lastSummary.subjectsCount === 1 ? 'subject' : 'subjects'
                          }`
                        : ''
                    }`
                  : `Imported ${lastSummary.modulesCount} modules · ${lastSummary.assignmentsCount} assignments · ${lastSummary.examsCount} exams`}
              </span>
            </div>
          )}

          {resetNotice && !lastSummary && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 text-xs text-[#3F3F46] dark:text-[#D4D4D8] bg-[#F7F7F6] dark:bg-[#1B1F2A] border border-[#E4E4E7] dark:border-[#2A2F3D] px-3 py-2 rounded-lg"
            >
              <CheckCircle2 className="w-4 h-4 text-[#3F5E78] dark:text-[#8FB4D4] shrink-0" />
              <span>{resetNotice}</span>
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="submit"
              data-testid="import-json-btn"
              disabled={!rawJson.trim() || isResetting}
              className="h-10 sm:h-9 px-4 inline-flex items-center gap-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-lg hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>Import JSON</span>
            </button>
          </div>
        </form>
      </section>

      {/* Linear Organized Container: Modules & Subjects -> Upcoming */}
      <div className="bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl divide-y divide-[#EAEAE8] dark:divide-[#232734]">
        <section aria-label="Modules and Connected Subjects" className="p-4 sm:p-5 space-y-3">
          {modules.length === 0 ? (
            <div className="space-y-2">
              <h2 className="text-[15px] font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                Modules
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] py-1">
                Import JSON above to map subjects, linked ECs, and exams.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EAEAE8] dark:divide-[#232734]">
              {modules.map((mod) => {
                const connected = getModuleConnectedEcs(mod);
                const ecsText =
                  connected > 0 ? `${connected}/${mod.targetEcs} EC` : `${mod.targetEcs} EC`;
                return (
                  <div key={mod.id} className="group py-3 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex items-start sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                        <h2 className="text-[15px] font-semibold text-[#18181B] dark:text-[#F4F4F5] leading-snug sm:truncate">
                          {mod.name}
                        </h2>
                        <span className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums shrink-0 whitespace-nowrap">
                          · {ecsText}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onChangeModules(modules.filter((m) => m.id !== mod.id))
                        }
                        aria-label={`Delete module ${mod.name}`}
                        className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-60 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] transition-opacity cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {mod.subjects.length > 0 && (
                      <div className="space-y-1.5">
                        {groupModuleSubjects(mod.subjects).map((cluster) => {
                          const clusterKey = `${mod.id}:${cluster.id}`;
                          const clusterTitle = resolveSubjectClusterTitle(cluster, exams);
                          const isEditingCluster = editingClusterKey === clusterKey;
                          const saveClusterTitle = () => {
                            const clean = clusterTitleDraft.trim().slice(0, 120);
                            if (!clean) {
                              setEditingClusterKey(null);
                              return;
                            }
                            const memberIds = new Set(cluster.subjects.map((s) => s.id));
                            onChangeModules(
                              modules.map((m) =>
                                m.id === mod.id
                                  ? {
                                      ...m,
                                      subjects: m.subjects.map((s) =>
                                        memberIds.has(s.id)
                                          ? { ...s, linkGroup: clean }
                                          : s
                                      ),
                                    }
                                  : m
                              )
                            );
                            setEditingClusterKey(null);
                          };

                          return (
                            <div
                              key={cluster.id}
                              data-testid={
                                cluster.isLinked
                                  ? `canvas-linked-cluster-${cluster.id}`
                                  : undefined
                              }
                              className={
                                cluster.isLinked
                                  ? 'rounded-lg border border-[#E5E5E3] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] px-3 py-2'
                                  : 'px-3'
                              }
                            >
                              {cluster.isLinked && (
                                <div className="flex items-center justify-between gap-2 pb-1.5 mb-1 border-b border-[#EAEAE8] dark:border-[#232734] text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                                  {isEditingCluster ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        saveClusterTitle();
                                      }}
                                      className="flex items-center gap-1 min-w-0 flex-1"
                                    >
                                      <input
                                        type="text"
                                        value={clusterTitleDraft}
                                        onChange={(e) => setClusterTitleDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Escape') {
                                            setEditingClusterKey(null);
                                          }
                                        }}
                                        placeholder="Grouping title"
                                        aria-label="Edit subject grouping title"
                                        autoFocus
                                        className="h-6 min-w-0 flex-1 max-w-[260px] px-2 text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded focus:outline-none focus:border-[#3F5E78]"
                                      />
                                      <button
                                        type="submit"
                                        aria-label="Save grouping title"
                                        className="h-6 w-6 inline-flex items-center justify-center rounded text-[#3F5E78] dark:text-[#8FB4D4] hover:bg-[#EAEAE8] dark:hover:bg-[#232734] cursor-pointer"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingClusterKey(null)}
                                        aria-label="Cancel editing grouping title"
                                        className="h-6 w-6 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#A1A1AA] hover:bg-[#EAEAE8] dark:hover:bg-[#232734] cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </form>
                                  ) : (
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="truncate text-[#3F3F46] dark:text-[#CBD5E1]">
                                        {clusterTitle}
                                      </span>
                                      <button
                                        type="button"
                                        data-testid={`rename-cluster-${cluster.id}`}
                                        onClick={() => {
                                          setEditingClusterKey(clusterKey);
                                          setClusterTitleDraft(
                                            clusterTitle === 'Linked' ? '' : clusterTitle
                                          );
                                        }}
                                        aria-label={`Rename ${clusterTitle} grouping`}
                                        title="Rename grouping"
                                        className="h-5 w-5 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#94A3B8] opacity-65 group-hover:opacity-100 focus:opacity-100 hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#EAEAE8] dark:hover:bg-[#232734] transition-opacity cursor-pointer shrink-0"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                  {cluster.combinedEcs > 0 && (
                                    <span className="tabular-nums font-semibold text-[#52525B] dark:text-[#CBD5E1] shrink-0">
                                      {cluster.combinedEcs} EC
                                    </span>
                                  )}
                                </div>
                              )}
                            <ul className={cluster.isLinked ? '' : 'space-y-0.5'}>
                              {cluster.subjects.map((sub, idx) => {
                                const isFirstInCluster = idx === 0;
                                const isLastInCluster =
                                  idx === cluster.subjects.length - 1;
                                const label = formatSubjectDisplayLabel(sub);
                                return (
                                  <li
                                    key={sub.id}
                                    className="relative flex items-center justify-between gap-3 text-[13px] py-1.5"
                                  >
                                    <div className="relative flex items-center self-stretch gap-2.5 min-w-0">
                                      <span className="relative self-stretch inline-flex items-center justify-center w-2.5 shrink-0">
                                        {cluster.isLinked && (
                                          <span
                                            aria-hidden="true"
                                            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 w-[1.5px] bg-[#CBD5E1] dark:bg-[#475569] ${
                                              isFirstInCluster
                                                ? 'top-1/2 -bottom-1.5'
                                                : isLastInCluster
                                                ? '-top-1.5 bottom-1/2'
                                                : '-top-1.5 -bottom-1.5'
                                            }`}
                                          />
                                        )}
                                        <span
                                          className={`relative z-10 w-2.5 h-2.5 rounded-[3px] shrink-0 ${
                                            cluster.isLinked
                                              ? 'ring-2 ring-[#F8F8F7] dark:ring-[#171B24]'
                                              : ''
                                          }`}
                                          style={{
                                            backgroundColor: getGoogleColorHex(
                                              sub.colorId
                                            ),
                                          }}
                                          aria-hidden="true"
                                        />
                                      </span>
                                      <span className="font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                                        {label.primary}
                                      </span>
                                      {label.secondary && (
                                        <span className="text-[#52525B] dark:text-[#A1A1AA] truncate">
                                          · {label.secondary}
                                        </span>
                                      )}
                                    </div>
                                    {sub.ecs > 0 && (
                                      <span className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums shrink-0">
                                        {sub.ecs} EC
                                      </span>
                                    )}
                                  </li>
                                );
                              })}
                                </ul>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <CanvasAssignments
          assignments={assignments}
          exams={exams}
          modules={modules}
          tasks={tasks}
          taskHistory={taskHistory}
          hasCustomPasted={hasCustomPasted}
          embedded
          showImportButton={false}
          onOpenImportPage={() => {}}
          onScheduleStudyBlock={onScheduleStudyBlock}
          onScheduleExamPrepBlock={onScheduleExamPrepBlock}
          onAddManualAssignment={onAddManualAssignment}
          onToggleAssignmentSubmitted={onToggleAssignmentSubmitted}
          onUpdateAssignmentNote={onUpdateAssignmentNote}
          onDeleteAssignment={onDeleteAssignment}
          onAddManualExam={onAddManualExam}
          onUpdateExam={onUpdateExam}
          onDeleteExam={onDeleteExam}
        />
      </div>
    </div>
  );
}
