/** Why a run must not pass CI: cases that never ran, then metrics below their threshold. */
export function gateFailures(
  overall: Record<string, number>,
  thresholds: Record<string, number | undefined>,
  results: { id: string; status: string; failureReason: string | null }[],
): string[] {
  const out: string[] = [];
  // A run that errored says nothing about quality; with placeholder thresholds it would pass silently.
  const broken = results.filter((r) => r.status === 'failed');
  if (broken.length) {
    const list = broken.map((r) => `${r.id}${r.failureReason ? ` (${r.failureReason})` : ''}`).join(', ');
    out.push(`${broken.length} case${broken.length === 1 ? '' : 's'} did not run: ${list}`);
  }
  for (const [k, min] of Object.entries(thresholds)) {
    const v = overall[k];
    if (typeof min === 'number' && typeof v === 'number' && v < min) out.push(`${k}: ${v} < ${min}`);
  }
  return out;
}
