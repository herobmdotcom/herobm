import { users } from '@herobm/db-schema';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Enforcer } from 'casbin';
import { eq, sql } from 'drizzle-orm';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { SetRolePermissionsDto } from './dto';

@Injectable()
export class RolesService {
  constructor(
    @Inject(CASBIN_ENFORCER) private enforcer: Enforcer,
    @Inject(DRIZZLE) private db: DrizzleDB,
  ) {}

  private async getAllRoleNames(): Promise<Set<string>> {
    const subjects = await this.enforcer.getAllSubjects();
    const roles = await this.enforcer.getAllRoles();
    const groupingPolicies = await this.enforcer.getGroupingPolicy();
    const groupSubjects = groupingPolicies.map((p) => p[0]);
    return new Set([...subjects, ...roles, ...groupSubjects]);
  }

  async roleExists(role: string): Promise<boolean> {
    const allRoles = await this.getAllRoleNames();
    return allRoles.has(role);
  }

  async findAllRoles() {
    const allRoles = await this.getAllRoleNames();

    const result = [];
    for (const r of allRoles) {
      result.push({
        role: r,
        ...(await this.getRoleDetails(r)),
      });
    }

    return result;
  }

  async getRoleDetails(role: string) {
    const localPolicies = await this.enforcer.getFilteredPolicy(0, role);
    const localPermissions = localPolicies.map((p) => ({
      resource: p[1],
      action: p[2],
      effect: p[3] || 'allow',
    }));

    const groupingPolicies = await this.enforcer.getFilteredGroupingPolicy(
      0,
      role,
    );
    const inherits = groupingPolicies.map((p) => p[1]);

    const implicitPolicies =
      await this.enforcer.getImplicitPermissionsForUser(role);
    const implicitPermissions = implicitPolicies.map((p) => ({
      sourceRole: p[0],
      resource: p[1],
      action: p[2],
      effect: p[3] || 'allow',
    }));

    return {
      permissions: localPermissions,
      inherits,
      implicitPermissions,
    };
  }

  async setRolePermissions(role: string, dto: SetRolePermissionsDto) {
    // ADV-267: Prevent Casbin CSV policy injection (forbid commas/newlines/whitespace)
    const safeToken = /^[a-zA-Z0-9:_*.-]{1,64}$/;
    if (!safeToken.test(role)) {
      throw new BadRequestException('Invalid role identifier format');
    }
    if (role === 'admin') {
      const hasRolesWrite = dto.permissions.some(
        (p) =>
          (p.resource === 'roles' || p.resource === '*') &&
          (p.action === 'write' || p.action === '*') &&
          p.effect === 'allow',
      );
      if (!hasRolesWrite) {
        throw new BadRequestException(
          'Cannot strip roles:write permission from the admin role',
        );
      }
    }
    for (const p of dto.permissions) {
      if (
        !safeToken.test(p.resource) ||
        !safeToken.test(p.action) ||
        (p.effect !== undefined && p.effect !== 'allow' && p.effect !== 'deny')
      ) {
        throw new BadRequestException('Invalid permission token format');
      }
    }
    if (dto.inherits) {
      for (const parent of dto.inherits) {
        if (!safeToken.test(parent)) {
          throw new BadRequestException('Invalid parent role identifier');
        }
      }
    }

    // 1. Remove all existing permissions for this role
    await this.enforcer.removeFilteredPolicy(0, role);

    // 2. Add new permissions
    for (const p of dto.permissions) {
      await this.enforcer.addPolicy(role, p.resource, p.action, p.effect);
    }

    // 3. Update inheritance
    await this.enforcer.removeFilteredGroupingPolicy(0, role);
    if (dto.inherits !== undefined) {
      for (const parent of dto.inherits) {
        await this.enforcer.addGroupingPolicy(role, parent);
      }
    } else {
      // Default behavior if not explicitly provided
      if (role !== 'admin' && role !== 'viewer') {
        await this.enforcer.addGroupingPolicy(role, 'viewer');
      }
    }

    return { role, ...(await this.getRoleDetails(role)) };
  }

  async deleteRole(role: string) {
    if (
      role === 'admin' ||
      role === 'viewer' ||
      role === 'webhook' ||
      role === 'agent'
    ) {
      throw new BadRequestException('Cannot delete system roles');
    }

    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, role));

    if (count > 0) {
      throw new BadRequestException(
        `Cannot delete role '${role}' because it is currently assigned to ${count} user(s). Reassign those users first.`,
      );
    }

    await this.enforcer.removeFilteredPolicy(0, role);
    await this.enforcer.removeFilteredGroupingPolicy(0, role);
    return { deleted: true };
  }
}
