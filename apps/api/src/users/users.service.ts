import { userEvents, users, userTwoFactor } from '@herobm/db-schema';
import { CUSTOMER_STATE } from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { and, eq, sql } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { RolesService } from '../roles/roles.service';
import { CreateUserDto, UpdateUserDto } from './dto';

/**
 * Whitelisted columns for public responses — passwordHash is NEVER returned.
 * All queries MUST use this selection, not a bare .select().
 */
const PUBLIC_COLUMNS = {
  userId: users.userId,
  username: users.username,
  displayName: users.displayName,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

const BCRYPT_ROUNDS = 10;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly rolesService: RolesService,
  ) {}

  private async assertRoleExists(role: string): Promise<void> {
    const exists = await this.rolesService.roleExists(role);
    if (!exists) {
      throw new BadRequestException(
        `Role '${role}' does not exist. Create it in Roles & Permissions first.`,
      );
    }
  }

  async findAll() {
    const userRows = await this.db
      .select({
        ...PUBLIC_COLUMNS,
        twoFactorEnabled:
          sql<boolean>`COALESCE(${userTwoFactor.isEnabled}, false)`.as(
            'two_factor_enabled',
          ),
      })
      .from(users)
      .leftJoin(userTwoFactor, eq(users.userId, userTwoFactor.userId))
      .orderBy(users.username);

    const events = await this.db
      .select()
      .from(userEvents)
      .orderBy(userEvents.createdOn);

    // Group events by userId
    const eventsByUser = new Map<string, typeof events>();
    for (const event of events) {
      const list = eventsByUser.get(event.userId) ?? [];
      list.push(event);
      eventsByUser.set(event.userId, list);
    }

    return userRows.map((user) => ({
      ...user,
      events: eventsByUser.get(user.userId) ?? [],
    }));
  }

  async getEvents() {
    return this.db
      .select()
      .from(userEvents)
      .orderBy(sql`${userEvents.createdOn} DESC`);
  }

  async findOne(id: string) {
    const rows = await this.db
      .select({
        ...PUBLIC_COLUMNS,
        twoFactorEnabled:
          sql<boolean>`COALESCE(${userTwoFactor.isEnabled}, false)`.as(
            'two_factor_enabled',
          ),
      })
      .from(users)
      .leftJoin(userTwoFactor, eq(users.userId, userTwoFactor.userId))
      .where(eq(users.userId, id))
      .limit(1);
    if (rows.length === 0) {
      throw new NotFoundException(`User not found`);
    }
    return rows[0];
  }

  async create(dto: CreateUserDto, actor: string) {
    await this.assertRoleExists(dto.role);
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const result = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          username: dto.username.trim().toLowerCase(),
          passwordHash,
          role: dto.role,
          displayName: dto.displayName?.trim() || null,
          email: dto.email?.trim().toLowerCase() || null,
          isActive: true,
        })
        .returning(PUBLIC_COLUMNS);

      await emitEvent(tx, {
        entityType: EntityType.USER,
        entityId: created.userId,
        eventType: EventType.CREATED,
        entityDisplayName: created.username,
        payload: {
          username: created.username,
          role: dto.role,
          displayName: dto.displayName || null,
          email: dto.email || null,
        },
        actor,
      });

      return created;
    });

    this.logger.log(
      `[AUDIT] User '${actor}' created user '${result.username}' (Name: ${dto.displayName || 'N/A'}) with role '${dto.role}'`,
    );

    return {
      ...result,
      twoFactorEnabled: false,
    };
  }

  async update(id: string, dto: UpdateUserDto, actorId: string, actor: string) {
    const target = await this.findOne(id);

    // ── Self-demotion guard (Finding 3) ────────────────────────────────
    if (actorId === id && dto.role && dto.role !== target.role) {
      throw new BadRequestException(
        'Cannot change your own role. Ask another administrator.',
      );
    }

    // ── Validate target role exists in Casbin ─────────────────────────
    if (dto.role !== undefined && dto.role !== target.role) {
      await this.assertRoleExists(dto.role);
    }

    // ── Last-admin guard (Finding 2) — role demotion ───────────────────
    if (target.role === 'admin' && dto.role && dto.role !== 'admin') {
      await this.assertNotLastAdmin(id);
    }

    const updatePayload: Partial<typeof users.$inferInsert> = {};
    const auditChanges: Record<string, unknown> = {};

    if (dto.role !== undefined && dto.role !== target.role) {
      updatePayload.role = dto.role;
      auditChanges.role = { from: target.role, to: dto.role };
    }

    if (dto.displayName !== undefined) {
      const newName = dto.displayName?.trim() || null;
      if (newName !== target.displayName) {
        updatePayload.displayName = newName;
        auditChanges.displayName = {
          from: target.displayName || null,
          to: newName,
        };
      }
    }

    if (dto.email !== undefined) {
      const newEmail = dto.email?.trim().toLowerCase() || null;
      if (newEmail !== target.email) {
        updatePayload.email = newEmail;
        auditChanges.email = { from: target.email || null, to: newEmail };
      }
    }

    if (dto.password) {
      updatePayload.passwordHash = await bcrypt.hash(
        dto.password,
        BCRYPT_ROUNDS,
      );
      // SECURITY: Never log the actual password — record only that it changed
      auditChanges.passwordHash = '(changed)';
    }

    if (Object.keys(updatePayload).length === 0) {
      return target; // Nothing to update
    }

    const rows = await this.db.transaction(async (tx: DrizzleDB) => {
      const [updated] = await tx
        .update(users)
        .set(updatePayload)
        .where(eq(users.userId, id))
        .returning(PUBLIC_COLUMNS);

      await emitEvent(tx, {
        entityType: EntityType.USER,
        entityId: id,
        eventType: EventType.UPDATED,
        entityDisplayName: updated.username,
        payload: auditChanges,
        actor,
      });

      return [updated];
    });

    this.logger.log(
      `[AUDIT] User '${actor}' updated user '${target.username}': ${Object.keys(auditChanges).join(', ')}`,
    );

    return {
      ...rows[0],
      twoFactorEnabled: target.twoFactorEnabled,
    };
  }

  async toggleActive(id: string, actorId: string, actor: string) {
    const target = await this.findOne(id);

    // ── Self-disable guard (Finding 3) ─────────────────────────────────
    if (actorId === id) {
      throw new BadRequestException('Cannot disable your own customer.');
    }

    // ── Last-admin guard (Finding 2) — disabling an admin ──────────────
    if (target.role === 'admin' && target.isActive) {
      await this.assertNotLastAdmin(id);
    }

    const newStatus = !target.isActive;

    const rows = await this.db.transaction(async (tx: DrizzleDB) => {
      const [updated] = await tx
        .update(users)
        .set({ isActive: newStatus })
        .where(eq(users.userId, id))
        .returning(PUBLIC_COLUMNS);

      await emitEvent(tx, {
        entityType: EntityType.USER,
        entityId: id,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: target.username,
        payload: {
          username: target.username,
          from: target.isActive
            ? CUSTOMER_STATE.ACTIVE
            : CUSTOMER_STATE.INACTIVE,
          to: newStatus ? CUSTOMER_STATE.ACTIVE : CUSTOMER_STATE.INACTIVE,
        },
        actor,
      });

      return [updated];
    });

    this.logger.log(
      `[AUDIT] User '${actor}' ${newStatus ? 'enabled' : 'disabled'} user '${target.username}'`,
    );

    return {
      ...rows[0],
      twoFactorEnabled: target.twoFactorEnabled,
    };
  }

  async remove(id: string, actorId: string, actor: string) {
    const target = await this.findOne(id);

    // ── Self-deletion guard ────────────────────────────────────────────
    if (actorId === id) {
      throw new BadRequestException('Cannot delete your own customer.');
    }

    // ── Last-admin guard (Finding 2) — deleting an admin ───────────────
    if (target.role === 'admin') {
      await this.assertNotLastAdmin(id);
    }

    await this.db.transaction(async (tx) => {
      await emitEvent(tx, {
        entityType: EntityType.USER,
        entityId: id,
        eventType: EventType.DELETED,
        entityDisplayName: target.username,
        payload: {
          username: target.username,
          role: target.role,
          displayName: target.displayName || null,
        },
        actor,
      });

      await tx.delete(users).where(eq(users.userId, id));
    });

    this.logger.log(
      `[AUDIT] User '${actor}' deleted user '${target.username}'`,
    );

    return { deleted: true };
  }

  // ── Private Helpers ────────────────────────────────────────────────────

  /**
   * Throws if the target user is the last active admin, preventing lockout.
   * @param excludeId The userId being modified/removed — excluded from the count.
   */
  private async assertNotLastAdmin(_excludeId: string) {
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));

    // If there's only 1 active admin and it's the one being modified → block
    if (count <= 1) {
      throw new BadRequestException(
        'Cannot remove or demote the last active administrator. ' +
          'Promote another user to admin first.',
      );
    }
  }
}
