import { expect, it } from 'vitest';
import { FakeProvider, textResult } from '../../src/llm/fake';

it('returns the script in order and records requests', async () => {
  const p = new FakeProvider([textResult('one'), textResult('two')]);
  const req = { model: 'm', system: 's', messages: [], maxTokens: 10 };
  expect((await p.generate(req)).parts).toEqual([{ type: 'text', text: 'one' }]);
  expect((await p.generate(req)).parts).toEqual([{ type: 'text', text: 'two' }]);
  expect(p.calls).toHaveLength(2);
  await expect(p.generate(req)).rejects.toThrow(/script exhausted/);
});
