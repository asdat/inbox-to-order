export interface User {
  id: string;
  tenantId: string | null;
  email: string;
  name: string;
  role: 'admin' | 'rep' | 'viewer';
  passwordHash: string;
}
type Row = {
  id: string;
  tenant_id: string | null;
  email: string;
  name: string;
  role: User['role'];
  password_hash: string;
};
const map = (r: Row): User => ({
  id: r.id,
  tenantId: r.tenant_id,
  email: r.email,
  name: r.name,
  role: r.role,
  passwordHash: r.password_hash,
});

export async function byEmail(db: D1Database, email: string): Promise<User | null> {
  const r = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email.toLowerCase()).first<Row>();
  return r ? map(r) : null;
}
export async function get(db: D1Database, id: string): Promise<User | null> {
  const r = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<Row>();
  return r ? map(r) : null;
}
