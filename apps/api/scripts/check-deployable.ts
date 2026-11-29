// Fails a production deploy that would ship placeholder data.
import { HISTORY, HISTORY_CAPTURED_WITH } from '../src/demo/history';

const problems: string[] = [];
if (HISTORY_CAPTURED_WITH !== 'live')
  problems.push(
    'src/demo/history.ts was captured in fake mode. Run `bun run capture-history --mode live` with real keys.',
  );
if (HISTORY.length !== 4) problems.push(`Expected 4 history entries, found ${HISTORY.length}.`);
if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  process.exit(1);
}
console.log('✓ deployable');
