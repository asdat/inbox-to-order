import type { RunStep } from '@ito/shared';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import StepRow from '../src/components/StepRow.vue';

const step = (over: Partial<RunStep>): RunStep => ({
  seq: 3,
  kind: 'tool_call',
  name: 'searchCatalog',
  input: { q: 'A4 80g' },
  output: { hits: 2 },
  tokensIn: 0,
  tokensOut: 0,
  tokensCached: 0,
  costUsd: 0,
  latencyMs: 12,
  error: null,
  ...over,
});

describe('StepRow', () => {
  it('renders a refused write tool call in the error style with its error text', () => {
    const w = mount(StepRow, {
      props: {
        step: step({
          name: 'createOrder',
          output: null,
          error: 'Tool createOrder is not available to the agent',
        }),
      },
    });
    expect(w.find('li').classes()).toContain('err');
    expect(w.text()).toContain('Tool createOrder is not available to the agent');
  });

  it('shows cost with four decimals, tokens and latency for a model call', () => {
    const w = mount(StepRow, {
      props: {
        step: step({
          kind: 'model_call',
          name: 'extract',
          tokensIn: 2100,
          tokensOut: 180,
          tokensCached: 1500,
          costUsd: 0.00123,
          latencyMs: 1830,
        }),
      },
    });
    expect(w.find('li').classes()).not.toContain('err');
    expect(w.text()).toContain('$0.0012');
    expect(w.text()).toContain('1.8 s');
    expect(w.text()).toContain('2,100 in');
  });

  it('keeps input and output JSON collapsed in details', () => {
    const w = mount(StepRow, { props: { step: step({}) } });
    expect(w.findAll('details')).toHaveLength(2);
    expect(w.find('details pre').text()).toContain('"q": "A4 80g"');
  });
});
