import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '@cs/database';
import type { Permission, UserScope } from '@cs/shared';
import { forbidden, unauthorized } from './errors';

export interface AccessClaims {
  sub: string;
  tv: number; // token version
  sid: string; // session id
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AccessClaims;
    user: AccessClaims;
  }
}
declare module 'fastify' {
  interface FastifyRequest {
    scope: UserScope;
    sessionId: string;
  }
}

export function sha256(s: string) {
  return createHash('sha256').update(s).digest('hex');
}
export function newRefreshToken() {
  return randomBytes(32).toString('base64url');
}

/** Tải người dùng + vai trò + quyền hiện hành từ DB (áp dụng thay đổi quyền ngay lập tức). */
export async function loadScope(db: Database, userId: string): Promise<(UserScope & { active: boolean; tokenVersion: number }) | null> {
  const res = await db.execute(sql`
    SELECT u.id, u.username, u.team_code, u.pc_from, u.pc_to, u.active, u.token_version,
           coalesce(array_agg(DISTINCT ur.role_code) FILTER (WHERE ur.role_code IS NOT NULL), '{}') AS roles,
           coalesce(array_agg(DISTINCT rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN role_permissions rp ON rp.role_code = ur.role_code
    WHERE u.id = ${userId}
    GROUP BY u.id`);
  const r = res.rows[0] as
    | { id: string; username: string; team_code: string | null; pc_from: number | null; pc_to: number | null; active: boolean; token_version: number; roles: string[]; permissions: Permission[] }
    | undefined;
  if (!r) return null;
  return {
    userId: r.id,
    username: r.username,
    teamCode: r.team_code,
    pcFrom: r.pc_from,
    pcTo: r.pc_to,
    roles: r.roles,
    permissions: r.permissions,
    active: r.active,
    tokenVersion: r.token_version,
  };
}

export function authenticate(db: Database) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    try {
      await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
    const claims = req.user;
    const scope = await loadScope(db, claims.sub);
    if (!scope || !scope.active || scope.tokenVersion !== claims.tv) throw unauthorized();
    req.scope = scope;
    req.sessionId = claims.sid;
  };
}

export function requirePermission(p: Permission) {
  return async (req: FastifyRequest) => {
    if (!req.scope?.permissions.includes(p)) throw forbidden();
  };
}
