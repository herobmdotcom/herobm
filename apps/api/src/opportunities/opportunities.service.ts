import {
  contacts,
  masterDataEvents,
  opportunities,
  opportunityContacts,
  opportunityNotes,
  opportunityOrganizations,
  organizations,
  projects,
  salesOrderLineItems,
  salesOrders,
} from '@herobm/db-schema';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, getTableColumns, ne, or, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

import { OPPORTUNITY_STATE } from '@herobm/shared';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  PaginatedResponse,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import {
  CreateOpportunityContactDto,
  CreateOpportunityDto,
  CreateOpportunityNoteDto,
  CreateOpportunityOrganizationDto,
  OpportunityNoteResponseDto,
  OpportunityQueryDto,
  OpportunityResponseDto,
  UpdateOpportunityContactDto,
  UpdateOpportunityDto,
  UpdateOpportunityOrganizationDto,
} from './dto';
import { enrichOpportunitiesList } from './opportunities.utils';

@Injectable()
export class OpportunitiesService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async createOpportunity(
    dto: CreateOpportunityDto,
    userId: string,
  ): Promise<OpportunityResponseDto> {
    const [newOpportunity] = await this.db
      .insert(opportunities)
      .values({
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        name: dto.name,
        type: dto.type,
        status: dto.status || 'open',
        ownerId: dto.ownerId,
        estimatedValue: dto.estimatedValue,
        currencyCode: dto.currencyCode,
        targetCloseDate: dto.targetCloseDate
          ? new Date(dto.targetCloseDate)
          : null,
        probability: dto.probability,
        actualValue: dto.actualValue,
        description: dto.description,
        metadata: dto.metadata ?? {},
      })
      .returning();

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: newOpportunity.opportunityId,
      eventType: EventType.CREATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_created',
        opportunityId: newOpportunity.opportunityId,
        opportunityName: newOpportunity.name,
      },
      actor: userId,
    });

    if (dto.organizationId) {
      await this.db.insert(opportunityOrganizations).values({
        opportunityId: newOpportunity.opportunityId,
        organizationId: dto.organizationId,
        roles: ['Customer'],
      });
    }

    return this.mapResponse({
      ...newOpportunity,
      organizationId: dto.organizationId ?? null,
    });
  }

  async updateOpportunity(
    id: string,
    dto: UpdateOpportunityDto,
    userId: string,
  ): Promise<OpportunityResponseDto> {
    const updateValues: Partial<typeof opportunities.$inferInsert> = {
      modifiedOn: new Date(),
    };
    if (dto.name !== undefined) updateValues.name = dto.name;
    if (dto.type !== undefined) updateValues.type = dto.type;
    if (dto.status !== undefined) updateValues.status = dto.status;
    if (dto.ownerId !== undefined) updateValues.ownerId = dto.ownerId;
    if (dto.estimatedValue !== undefined)
      updateValues.estimatedValue = dto.estimatedValue;
    if (dto.currencyCode !== undefined)
      updateValues.currencyCode = dto.currencyCode;
    if (dto.targetCloseDate !== undefined)
      updateValues.targetCloseDate = dto.targetCloseDate
        ? new Date(dto.targetCloseDate)
        : null;
    if (dto.probability !== undefined)
      updateValues.probability = dto.probability;
    if (dto.actualValue !== undefined)
      updateValues.actualValue = dto.actualValue;
    if (dto.description !== undefined)
      updateValues.description = dto.description;
    if (dto.metadata !== undefined) updateValues.metadata = dto.metadata;

    const [updatedOpportunity] = await this.db
      .update(opportunities)
      .set(updateValues)
      .where(eq(opportunities.opportunityId, id))
      .returning();

    if (!updatedOpportunity) {
      throw new NotFoundException(`Opportunity with ID ${id} not found`);
    }

    if (dto.organizationId !== undefined) {
      const existing = await this.db.query.opportunityOrganizations.findFirst({
        where: eq(opportunityOrganizations.opportunityId, id),
      });
      if (dto.organizationId) {
        if (existing) {
          await this.db
            .update(opportunityOrganizations)
            .set({ organizationId: dto.organizationId })
            .where(
              eq(
                opportunityOrganizations.opportunityOrganizationId,
                existing.opportunityOrganizationId,
              ),
            );
        } else {
          await this.db.insert(opportunityOrganizations).values({
            opportunityId: id,
            organizationId: dto.organizationId,
            roles: ['Customer'],
          });
        }
      } else if (existing) {
        await this.db
          .delete(opportunityOrganizations)
          .where(
            eq(
              opportunityOrganizations.opportunityOrganizationId,
              existing.opportunityOrganizationId,
            ),
          );
      }
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: updatedOpportunity.opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_updated',
        opportunityId: updatedOpportunity.opportunityId,
        opportunityName: updatedOpportunity.name,
      },
      actor: userId,
    });

    return this.mapResponse({
      ...updatedOpportunity,
      ...(dto.organizationId !== undefined
        ? { organizationId: dto.organizationId || null }
        : {}),
    });
  }

  async archiveOpportunity(
    id: string,
    userId: string,
  ): Promise<OpportunityResponseDto> {
    const [updatedOpportunity] = await this.db
      .update(opportunities)
      // eslint-disable-next-line no-restricted-syntax -- Allowed for archive
      .set({ stateCode: OPPORTUNITY_STATE.ARCHIVED, modifiedOn: new Date() })
      .where(eq(opportunities.opportunityId, id))
      .returning();

    if (!updatedOpportunity) {
      throw new NotFoundException(`Opportunity with ID ${id} not found`);
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: id,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_archived',
        opportunityId: id,
      },
      actor: userId,
    });

    return this.mapResponse(updatedOpportunity);
  }

  async unarchiveOpportunity(
    id: string,
    userId: string,
  ): Promise<OpportunityResponseDto> {
    const [updatedOpportunity] = await this.db
      .update(opportunities)
      // eslint-disable-next-line no-restricted-syntax -- Allowed for unarchive
      .set({ stateCode: OPPORTUNITY_STATE.ACTIVE, modifiedOn: new Date() })
      .where(eq(opportunities.opportunityId, id))
      .returning();

    if (!updatedOpportunity) {
      throw new NotFoundException(`Opportunity with ID ${id} not found`);
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: id,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_unarchived',
        opportunityId: id,
      },
      actor: userId,
    });

    return this.mapResponse(updatedOpportunity);
  }

  async getOpportunity(id: string): Promise<OpportunityResponseDto> {
    const opp = await this.db.query.opportunities.findFirst({
      where: eq(opportunities.opportunityId, id),
      with: {
        owner: true,
        notes: {
          with: {
            createdBy: true,
          },
        },
        opportunityOrganizations: {
          with: {
            organization: {
              with: {
                customers: true,
              },
            },
          },
        },
        opportunityContacts: {
          with: {
            contact: true,
          },
        },
      },
    });

    if (!opp) {
      throw new NotFoundException(`Opportunity with ID ${id} not found`);
    }

    const [revenueRes] = await this.db
      .select({
        dealRevenue:
          sql<number>`COALESCE(SUM(${salesOrderLineItems.totalAmount}::numeric), 0)::float8`.mapWith(
            Number,
          ),
        quoteCount: sql<number>`COUNT(DISTINCT ${salesOrders.salesOrderId})::int`,
      })
      .from(salesOrders)
      .leftJoin(
        salesOrderLineItems,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .where(
        and(
          eq(salesOrders.opportunityId, id),
          sql`${salesOrders.stateCode} NOT IN ('cancelled', 'archived')`,
        ),
      );

    const [projectCountRes] = await this.db
      .select({
        projectCount: sql<number>`COUNT(DISTINCT ${projects.projectId})::int`,
      })
      .from(projects)
      .where(
        and(
          eq(projects.opportunityId, id),
          sql`${projects.stateCode} != 'cancelled'`,
        ),
      );

    const events = await this.db
      .select()
      .from(masterDataEvents)
      .where(eq(masterDataEvents.entityId, id))
      .orderBy(sql`${masterDataEvents.createdOn} DESC`);

    return this.mapResponse({
      ...opp,
      opportunityOrganizations: opp.opportunityOrganizations || [],
      opportunityActors: opp.opportunityOrganizations || [],
      events,
      dealRevenue: revenueRes?.dealRevenue ?? 0,
      quoteCount: revenueRes?.quoteCount ?? 0,
      projectCount: projectCountRes?.projectCount ?? 0,
    });
  }

  async addOpportunityNote(
    opportunityId: string,
    dto: CreateOpportunityNoteDto,
    userId: string,
  ): Promise<OpportunityNoteResponseDto> {
    await this.getOpportunity(opportunityId);

    const [newNote] = await this.db
      .insert(opportunityNotes)
      .values({
        opportunityId,
        content: dto.content,
        createdById: userId,
      })
      .returning();

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_note_added',
        opportunityId,
        noteId: newNote.noteId,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return newNote as unknown as OpportunityNoteResponseDto;
  }

  async getOpportunityNotes(
    opportunityId: string,
  ): Promise<OpportunityNoteResponseDto[]> {
    await this.getOpportunity(opportunityId);

    const notes = await this.db.query.opportunityNotes.findMany({
      where: eq(opportunityNotes.opportunityId, opportunityId),
      orderBy: [desc(opportunityNotes.createdOn)],
      with: {
        createdBy: true,
      },
    });

    return notes as unknown as OpportunityNoteResponseDto[];
  }

  async deleteOpportunityNote(
    opportunityId: string,
    noteId: string,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const [deleted] = await this.db
      .delete(opportunityNotes)
      .where(
        and(
          eq(opportunityNotes.opportunityId, opportunityId),
          eq(opportunityNotes.noteId, noteId),
        ),
      )
      .returning();

    if (!deleted) {
      throw new NotFoundException('Note not found for this opportunity');
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_note_removed',
        opportunityId,
        noteId,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async addOpportunityContact(
    opportunityId: string,
    dto: CreateOpportunityContactDto,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const contact = await this.db.query.contacts.findFirst({
      where: eq(contacts.contactId, dto.contactId),
    });

    if (!contact) {
      throw new NotFoundException(`Contact with ID ${dto.contactId} not found`);
    }

    const existing = await this.db.query.opportunityContacts.findFirst({
      where: and(
        eq(opportunityContacts.opportunityId, opportunityId),
        eq(opportunityContacts.contactId, dto.contactId),
      ),
    });

    if (existing) {
      await this.db
        .update(opportunityContacts)
        .set({ roles: dto.roles })
        .where(
          eq(
            opportunityContacts.opportunityContactId,
            existing.opportunityContactId,
          ),
        );
    } else {
      await this.db.insert(opportunityContacts).values({
        opportunityId,
        contactId: dto.contactId,
        roles: dto.roles,
      });
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_contact_linked',
        opportunityId,
        contactId: dto.contactId,
        contactName:
          contact.fullName || `${contact.firstName} ${contact.lastName}`,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async updateOpportunityContact(
    opportunityId: string,
    contactId: string,
    dto: UpdateOpportunityContactDto,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const existing = await this.db.query.opportunityContacts.findFirst({
      where: and(
        eq(opportunityContacts.opportunityId, opportunityId),
        eq(opportunityContacts.contactId, contactId),
      ),
    });

    if (!existing) {
      throw new NotFoundException(
        'Contact link not found for this opportunity',
      );
    }

    await this.db
      .update(opportunityContacts)
      .set({ roles: dto.roles })
      .where(
        eq(
          opportunityContacts.opportunityContactId,
          existing.opportunityContactId,
        ),
      );

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_contact_roles_updated',
        opportunityId,
        contactId,
        roles: dto.roles,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async deleteOpportunityContact(
    opportunityId: string,
    contactId: string,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const contact = await this.db.query.contacts.findFirst({
      where: eq(contacts.contactId, contactId),
    });

    const [deleted] = await this.db
      .delete(opportunityContacts)
      .where(
        and(
          eq(opportunityContacts.opportunityId, opportunityId),
          eq(opportunityContacts.contactId, contactId),
        ),
      )
      .returning();

    if (!deleted) {
      throw new NotFoundException(
        'Contact link not found for this opportunity',
      );
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_contact_unlinked',
        opportunityId,
        contactId,
        contactName: contact
          ? contact.fullName || `${contact.firstName} ${contact.lastName}`
          : undefined,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async addOpportunityOrganization(
    opportunityId: string,
    dto: CreateOpportunityOrganizationDto,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const organizationId = dto.organizationId;

    if (!organizationId) {
      throw new NotFoundException('organizationId is required');
    }

    const org = await this.db.query.organizations.findFirst({
      where: eq(organizations.organizationId, organizationId),
    });

    if (!org) {
      throw new NotFoundException(
        `Organization with ID ${organizationId} not found`,
      );
    }

    const existing = await this.db.query.opportunityOrganizations.findFirst({
      where: and(
        eq(opportunityOrganizations.opportunityId, opportunityId),
        eq(opportunityOrganizations.organizationId, organizationId),
      ),
    });

    if (existing) {
      await this.db
        .update(opportunityOrganizations)
        .set({ roles: dto.roles })
        .where(
          eq(
            opportunityOrganizations.opportunityOrganizationId,
            existing.opportunityOrganizationId,
          ),
        );
    } else {
      await this.db.insert(opportunityOrganizations).values({
        opportunityId,
        organizationId,
        roles: dto.roles,
      });
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_organization_linked',
        opportunityId,
        organizationId,
        organizationName: org.name,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async updateOpportunityOrganization(
    opportunityId: string,
    organizationId: string,
    dto: UpdateOpportunityOrganizationDto,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const existing = await this.db.query.opportunityOrganizations.findFirst({
      where: and(
        eq(opportunityOrganizations.opportunityId, opportunityId),
        eq(opportunityOrganizations.organizationId, organizationId),
      ),
    });

    if (!existing) {
      throw new NotFoundException(
        'Organization link not found for this opportunity',
      );
    }

    await this.db
      .update(opportunityOrganizations)
      .set({ roles: dto.roles })
      .where(
        eq(
          opportunityOrganizations.opportunityOrganizationId,
          existing.opportunityOrganizationId,
        ),
      );

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_organization_roles_updated',
        opportunityId,
        organizationId,
        roles: dto.roles,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async deleteOpportunityOrganization(
    opportunityId: string,
    organizationId: string,
    userId: string,
  ): Promise<{ success: boolean }> {
    await this.getOpportunity(opportunityId);

    const org = await this.db.query.organizations.findFirst({
      where: eq(organizations.organizationId, organizationId),
    });

    const [deleted] = await this.db
      .delete(opportunityOrganizations)
      .where(
        and(
          eq(opportunityOrganizations.opportunityId, opportunityId),
          eq(opportunityOrganizations.organizationId, organizationId),
        ),
      )
      .returning();

    if (!deleted) {
      throw new NotFoundException(
        'Organization link not found for this opportunity',
      );
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: opportunityId,
      eventType: EventType.UPDATED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_organization_unlinked',
        opportunityId,
        organizationId,
        organizationName: org?.name,
      },
      actor: userId,
    });

    await this.touchOpportunity(opportunityId);
    return { success: true };
  }

  async getOpportunities(
    query?: OpportunityQueryDto,
  ): Promise<PaginatedResponse<OpportunityResponseDto>> {
    const includeArchived = query?.includeArchived ?? false;
    const {
      limit = 50,
      direction = 'next',
      cursor,
    } = parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      opportunityId: assertValidUuid,
      createdOn: assertValidIsoTimestamp,
    });
    const conditions = [];

    if (!includeArchived) {
      conditions.push(ne(opportunities.stateCode, OPPORTUNITY_STATE.ARCHIVED));
    }
    if (query?.organizationId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM ${opportunityOrganizations} WHERE ${opportunityOrganizations.opportunityId} = ${opportunities.opportunityId} AND ${opportunityOrganizations.organizationId} = ${query.organizationId})`,
      );
    }
    if (query?.contactId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM ${opportunityContacts} WHERE ${opportunityContacts.opportunityId} = ${opportunities.opportunityId} AND ${opportunityContacts.contactId} = ${query.contactId})`,
      );
    }
    if (query?.status) {
      conditions.push(eq(opportunities.status, query.status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let qb = this.db
      .select({
        ...getTableColumns(opportunities),
        createdOnCursor: sql<string>`to_char(${opportunities.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(opportunities)
      .$dynamic();
    if (whereClause) {
      qb = qb.where(whereClause);
    }

    const { data, nextCursor, prevCursor } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const op = dir === 'next' ? sql`<` : sql`>`;
        const idOp = dir === 'next' ? sql`>` : sql`<`;
        const cursorTs = sql`${c.createdOn}::timestamptz`;

        const cursorCond = or(
          sql`${opportunities.createdOn} ${op} ${cursorTs}`,
          and(
            sql`${opportunities.createdOn} = ${cursorTs}`,
            sql`${opportunities.opportunityId} ${idOp} ${c.opportunityId}`,
          ),
        );

        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const sortOrder = dir === 'next' ? desc : asc;
        const idSortOrder = dir === 'next' ? asc : desc;
        return q.orderBy(
          sortOrder(opportunities.createdOn),
          idSortOrder(opportunities.opportunityId),
        );
      },
      encodeRow: (item) => ({
        opportunityId: item.opportunityId,
        createdOn:
          item.createdOnCursor ??
          (item.createdOn
            ? new Date(item.createdOn).toISOString()
            : new Date(0).toISOString()),
      }),
    });

    // Eagerly enrich page with organizations/actors and owner for immediate cards display
    const enrichedData = await enrichOpportunitiesList(
      this.db,
      data.map(({ createdOnCursor: _c, ...rest }) => rest),
    );

    return {
      data: enrichedData.map((o) => this.mapResponse(o)),
      limit,
      nextCursor,
      prevCursor,
    };
  }

  async deleteOpportunity(
    id: string,
    userId: string,
  ): Promise<{ success: boolean }> {
    const [deletedOpportunity] = await this.db
      .delete(opportunities)
      .where(eq(opportunities.opportunityId, id))
      .returning();

    if (!deletedOpportunity) {
      throw new NotFoundException(`Opportunity with ID ${id} not found`);
    }

    await emitEvent(this.db, {
      entityType: EntityType.OPPORTUNITY,
      entityId: id,
      eventType: EventType.DELETED,
      entityDisplayName: 'Opportunity',
      payload: {
        action: 'opportunity_deleted',
        opportunityId: id,
        opportunityName: deletedOpportunity.name,
      },
      actor: userId,
    });

    return { success: true };
  }

  // @herobm-skip-audit
  private async touchOpportunity(opportunityId: string) {
    await this.db
      .update(opportunities)
      .set({ modifiedOn: new Date() })
      .where(eq(opportunities.opportunityId, opportunityId));
  }

  private mapResponse(item: Record<string, unknown>): OpportunityResponseDto {
    const orgs = (item.opportunityOrganizations || item.opportunityActors) as
      | Array<{
          organizationId?: string;
          organization?: {
            organizationId?: string;
            customers?: Array<{ customerId?: string }>;
          };
        }>
      | undefined;
    const primaryOrg = orgs?.[0];
    const organizationId =
      (item.organizationId as string | undefined) ??
      primaryOrg?.organizationId ??
      primaryOrg?.organization?.organizationId ??
      null;
    const customerId =
      (item.customerId as string | undefined) ??
      primaryOrg?.organization?.customers?.[0]?.customerId ??
      null;

    return {
      ...item,
      organizationId,
      customerId,
    } as unknown as OpportunityResponseDto;
  }
}
