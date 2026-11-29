import { buildTenant } from './build';
import { officeTenant } from './office';
import type { SeedTenant } from './types';

export function seedData(): SeedTenant[] {
  return [officeTenant(), buildTenant()];
}
