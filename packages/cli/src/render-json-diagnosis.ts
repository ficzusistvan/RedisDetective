import { toDiagnosisJson } from '@redis-detective/core';
import type { DiagnosisReport } from '@redis-detective/core';
import type { CiGateResult } from '@redis-detective/core';

import { deploymentWarningsFromSnapshots } from './deployment-warning.js';

export { DIAGNOSIS_REPORT_SCHEMA_VERSION, DIAGNOSIS_REPORT_TYPE } from '@redis-detective/core';

/**
 * Renders a diagnosis as JSON for `--json`.
 *
 * Includes the snapshots and the full `EvidenceGraph`, so a file a user sends us is the same data
 * the tool reasoned about. The payload is built by `toDiagnosisJson` so the CLI string and the
 * library object cannot drift apart.
 */
export function renderJsonDiagnosis(
  report: DiagnosisReport,
  gate: CiGateResult | null = null,
): string {
  const payload = toDiagnosisJson(report, gate);
  const warnings = deploymentWarningsFromSnapshots(report.snapshots);
  const documented = warnings.length === 0 ? payload : { ...payload, warnings };
  return `${JSON.stringify(documented, null, 2)}\n`;
}
