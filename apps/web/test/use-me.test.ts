import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMe } from '../src/composables/useMe';

afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = 'signed_in=; max-age=0; path=/';
  useMe().clear();
});

describe('useMe', () => {
  it('resolves null without calling the API when there is no signed-in marker', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await useMe().load()).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('asks the API when the signed-in marker is present', async () => {
    document.cookie = 'signed_in=1; path=/';
    const me = { id: 'u', name: 'Rep', role: 'rep', activeTenant: 'office', tenants: [] };
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify(me), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', f);
    expect(await useMe().load()).toMatchObject({ name: 'Rep' });
    expect(f).toHaveBeenCalledOnce();
  });
});
