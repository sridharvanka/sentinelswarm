import { checkPatchWriteBoundary, checkReproWriteBoundary, runStaticSecurityAudit } from '@/lib/repo/guardrails';
import type { SwarmTicketState } from './types';

export function getMergeBlockReason(ticket: SwarmTicketState): string | null {
  if (ticket.status !== 'PR_OPENED' || ticket.pr?.status !== 'DRAFT') return 'Only an open draft PR can be merged.';
  if (!ticket.guardrails.repro_gate_passed || !ticket.reproduction.failed_on_main) return 'Reproduction gate has not passed.';
  if (!ticket.patch.repro_test_passed || !ticket.patch.full_suite_passed || !ticket.patch.typecheck_passed) return 'Patch verification has not passed.';
  if (ticket.patch.security_review !== 'APPROVED' || !ticket.patch.sast_checks_passed) return 'Security review has not approved this patch.';
  const paths = Object.keys(ticket.patch.file_contents);
  if (!paths.length || paths.some((path) => !checkPatchWriteBoundary(path).allowed)) return 'Patch contains an invalid or protected path.';
  if (!runStaticSecurityAudit(ticket.patch.file_contents).passed) return 'Patch failed static security checks.';
  if (!ticket.reproduction.test_file || !ticket.reproduction.test_code || !checkReproWriteBoundary(ticket.reproduction.test_file).allowed) return 'A valid reproduction test is required.';
  return null;
}
