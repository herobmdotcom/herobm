import { ForbiddenException } from '@nestjs/common';
import { DataSourcesController } from './data-sources.controller';

describe('DataSourcesController security (ADV-256)', () => {
  it('blocks sample-report when user lacks provider requiredPermissions', async () => {
    const registry = {
      getProvider: jest.fn().mockReturnValue({
        slug: 'gl_journal_entries',
        requiredPermissions: [{ resource: 'gl', action: 'read' }],
        fetchData: jest.fn().mockResolvedValue([{ secret: true }]),
      }),
    };
    const enforcer = {
      enforce: jest.fn().mockResolvedValue(false),
    };
    const controller = new DataSourcesController(
      registry as never,
      enforcer as never,
    );

    await expect(
      controller.getSampleReport('gl_journal_entries', {
        userId: 'u1',
        username: 'bob',
        role: 'sales',
        email: null,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
