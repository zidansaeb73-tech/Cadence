import type {
  AcademicModule,
  CanvasAssignmentItem,
  ExamItem,
} from '../types';
import {
  normalizeParsedAcademicModules,
  normalizeParsedCanvasAssignment,
  normalizeParsedCanvasExam,
  sortAssignmentsByDue,
  sortExamsByDate,
} from './schedule';

export const EXTERNAL_AI_IMPORT_PROMPT = `Convert the university module manual I paste below into STRICT JSON ONLY (no markdown prose, no comments, no explanations).

Use this exact generic JSON schema (works for any module, semester, or course):
{
  "modules": [
    {
      "name": "<Exact module or term title from the pasted text>",
      "targetEcs": 0,
      "subjects": [
        {
          "code": "<SHORT_CODE>",
          "name": "<Full subject name>",
          "ecs": 0,
          "linkGroup": ""
        }
      ]
    }
  ]
}

Rules (adapt strictly to the pasted text):
- Output ONLY valid JSON containing the "modules" array. Do NOT include assignments, exams, midterms, retakes, study plans, study blocks, or tasks — I add assignments and exams myself manually.
- Use ONLY facts from my pasted module manual. Never invent missing names, codes, or credits.
- Never collapse a module into a single subject named "Module X" when individual subjects are listed inside it. Extract every subject inside the module as its own entry in "subjects".
- Set "targetEcs" to the module's stated total ECs/credits (or the sum of its subjects if the total is not stated, or 0 if no credit system is used).
- Linked subjects rule: if 2 or more subjects with separate ECs/credits are linked under a shared unit or grouping (e.g., passing requires all of them, failing one fails the other, or they combine into one EC unit), give those linked subjects the exact same grouping title from the manual in "linkGroup" (for example "Core Systems Unit", "Foundations Track"; use a short label like "Group A" only if the manual does not name the grouping). Use "" for standalone subjects.
- Keep exams, midterms, finals, resits, retakes, makeups, and herkansing out of "subjects" (do NOT list them as subjects).

PASTE MY MODULE MANUAL BELOW:`;

export const BLANK_MODULE_TEMPLATE = JSON.stringify(
  {
    modules: [
      {
        name: 'Module Title',
        targetEcs: 15,
        subjects: [
          {
            code: 'SUB1',
            name: 'Subject Name',
            ecs: 3,
            linkGroup: 'Core Unit Title',
          },
          {
            code: 'SUB2',
            name: 'Linked Subject Name',
            ecs: 2,
            linkGroup: 'Core Unit Title',
          },
          {
            code: 'SUB3',
            name: 'Standalone Subject',
            ecs: 5,
            linkGroup: '',
          },
        ],
      },
    ],
  },
  null,
  2
);

export interface ManualCanvasImportPayload {
  modules: AcademicModule[];
  assignments: CanvasAssignmentItem[];
  exams: ExamItem[];
}

function normalizeInvisibleAndQuotes(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\u2060]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
}

function extractJsonCandidate(raw: string): string {
  const normalized = normalizeInvisibleAndQuotes(raw).trim();

  // 1. Prefer a fenced code block anywhere in the pasted reply (even with intro/outro text)
  const fenced = /```(?:json|JSON)?\s*([\s\S]*?)\s*```/.exec(normalized);
  if (fenced && fenced[1].trim()) {
    return fenced[1].trim();
  }

  // 2. Otherwise slice from the first '{' to the last '}' (prefer objects over stray '[note]' in prose)
  const firstObj = normalized.indexOf('{');
  const lastObj = normalized.lastIndexOf('}');
  const firstArr = normalized.indexOf('[');
  const lastArr = normalized.lastIndexOf(']');

  if (normalized.startsWith('[') && lastArr > firstArr) {
    return normalized.slice(firstArr, lastArr + 1);
  }
  if (firstObj !== -1 && lastObj > firstObj) {
    return normalized.slice(firstObj, lastObj + 1);
  }
  if (firstArr !== -1 && lastArr > firstArr) {
    return normalized.slice(firstArr, lastArr + 1);
  }

  return normalized;
}

/**
 * Removes JS-style comments and trailing commas strictly outside quoted strings.
 */
function repairCommonJsonQuirks(jsonText: string): string {
  let out = '';
  let inString = false;
  let escapeNext = false;

  for (let i = 0; i < jsonText.length; i++) {
    const ch = jsonText[i];
    const next = jsonText[i + 1];

    if (inString) {
      out += ch;
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === '\\') {
        escapeNext = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    // Single-line comment // ...
    if (ch === '/' && next === '/') {
      while (i < jsonText.length && jsonText[i] !== '\n') i++;
      out += '\n';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < jsonText.length && !(jsonText[i] === '*' && jsonText[i + 1] === '/')) {
        i++;
      }
      i++;
      continue;
    }

    out += ch;
  }

  // Remove trailing commas before closing '}' or ']'
  return out.replace(/,(\s*[}\]])/g, '$1').trim();
}

function tryParseJsonFlexible(raw: string): unknown {
  const candidate = extractJsonCandidate(raw);
  try {
    return JSON.parse(candidate);
  } catch (firstErr) {
    const repaired = repairCommonJsonQuirks(candidate);
    try {
      return JSON.parse(repaired);
    } catch {
      // Also handle case where someone pasted a prose line inside the code fence before '{'
      const objStart = repaired.indexOf('{');
      const objEnd = repaired.lastIndexOf('}');
      if (objStart > 0 && objEnd > objStart) {
        try {
          return JSON.parse(repaired.slice(objStart, objEnd + 1));
        } catch {
          // fall through to clear error
        }
      }
      const detail = firstErr instanceof Error ? firstErr.message : 'Syntax error';
      throw new Error(`Could not read JSON (${detail}). Copy only the JSON block and try again.`);
    }
  }
}

/**
 * Parses a pasted module-manual JSON payload prepared with any external AI using
 * EXTERNAL_AI_IMPORT_PROMPT. Tolerates intro/outro prose, code fences, smart quotes,
 * comments, trailing commas, bare arrays, and single module objects.
 */
export function parseManualCanvasJson(rawInput: string): ManualCanvasImportPayload {
  if (!rawInput || !rawInput.trim()) {
    throw new Error('Paste JSON output before importing.');
  }

  const parsed = tryParseJsonFlexible(rawInput);

  let record: Record<string, unknown>;
  if (Array.isArray(parsed)) {
    record = { modules: parsed };
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.modules) && !Array.isArray(obj.assignments) && !Array.isArray(obj.exams)) {
      if (obj.module && typeof obj.module === 'object') {
        record = { modules: [obj.module] };
      } else if (Array.isArray(obj.subjects) || typeof obj.name === 'string') {
        record = { modules: [obj] };
      } else {
        record = obj;
      }
    } else {
      record = obj;
    }
  } else {
    throw new Error('Expected a JSON object containing a "modules" array.');
  }

  const rawModules = Array.isArray(record.modules) ? record.modules : [];
  const rawAssignments = Array.isArray(record.assignments) ? record.assignments : [];
  const rawExams = Array.isArray(record.exams) ? record.exams : [];

  const modules = normalizeParsedAcademicModules(
    rawModules as Array<{
      name?: string;
      targetEcs?: number;
      colorId?: string;
      subjects?: Array<{
        code?: string;
        name?: string;
        ecs?: number;
        colorId?: string;
        linkGroup?: string;
        linkGroupTitle?: string;
        groupName?: string;
        unitName?: string;
      }>;
    }>
  );

  const assignments = sortAssignmentsByDue(
    rawAssignments.map((item, idx) =>
      normalizeParsedCanvasAssignment(
        (item && typeof item === 'object' ? item : {}) as {
          courseCode?: string;
          courseName?: string;
          title?: string;
          dueAt?: string | null;
          pointsPossible?: number | null;
          description?: string | null;
          submitted?: boolean;
          submittedAt?: string | null;
          personalNote?: string | null;
        },
        idx
      )
    )
  );

  const exams = sortExamsByDate(
    rawExams.map((item, idx) =>
      normalizeParsedCanvasExam(
        (item && typeof item === 'object' ? item : {}) as {
          courseCode?: string;
          courseName?: string;
          title?: string;
          dateTime?: string | null;
          location?: string | null;
          isRetake?: boolean;
        },
        idx
      )
    )
  );

  if (modules.length === 0 && assignments.length === 0 && exams.length === 0) {
    throw new Error(
      'No modules found in the JSON. Make sure the "modules" array has at least one module.'
    );
  }

  return { modules, assignments, exams };
}
