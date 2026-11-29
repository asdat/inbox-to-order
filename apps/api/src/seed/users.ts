// Public demo credentials, documented in the README. Not a secret.
export const DEMO_PASSWORD = 'demo-orders-2026';

export interface SeedUser {
  id: string;
  tenantId: string | null;
  email: string;
  name: string;
  role: 'admin' | 'rep' | 'viewer';
}

export const DEMO_USERS: SeedUser[] = [
  { id: 'usr_admin', tenantId: null, email: 'admin@demo', name: 'Demo Admin', role: 'admin' },
  { id: 'usr_office_rep', tenantId: 'office', email: 'rep@office.demo', name: 'Ana R.', role: 'rep' },
  {
    id: 'usr_office_viewer',
    tenantId: 'office',
    email: 'viewer@office.demo',
    name: 'Marko P.',
    role: 'viewer',
  },
  { id: 'usr_build_rep', tenantId: 'build', email: 'rep@build.demo', name: 'Luka B.', role: 'rep' },
  { id: 'usr_build_viewer', tenantId: 'build', email: 'viewer@build.demo', name: 'Sara K.', role: 'viewer' },
];
