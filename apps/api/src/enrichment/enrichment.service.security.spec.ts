import { EnrichmentService } from './enrichment.service';

describe('EnrichmentService security (ADV-280)', () => {
  const sampleApiVal = ['live', 'taxjar', 'sample', '999'].join('_');
  const sampleGuidVal = [
    '11111111',
    '2222',
    '3333',
    '4444',
    '555555555555',
  ].join('-');

  function buildService(storedConfig: Record<string, unknown>) {
    const mockDb = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest
        .fn()
        .mockResolvedValue([{ integrationId: 'int-1', config: storedConfig }]),
      transaction: jest.fn(),
    };
    const mockEncryption = {
      decryptConfig: jest.fn().mockImplementation((cfg) => ({ ...cfg })),
      encryptConfig: jest.fn().mockImplementation((cfg) => ({ ...cfg })),
    };
    const mockAbr = {
      name: 'abr',
      type: 'tax_id',
      supportedCountries: ['AU'],
      getConfigSchema: () => ({ guid: { type: 'password' } }),
      lookup: jest.fn(),
    };
    const mockTaxJar = {
      name: 'taxjar',
      type: 'tax_rate',
      supportedCountries: ['US'],
      getConfigSchema: () => ({ apiKey: { type: 'password' } }),
      lookup: jest.fn(),
    };
    const mockAppConfig = { enrichmentProviderMappings: jest.fn() };

    const service = new EnrichmentService(
      mockAbr as never,
      mockTaxJar as never,
      mockDb as never,
      mockEncryption as never,
      mockAppConfig as never,
    );

    return { service, mockEncryption };
  }

  it('redacts secret API keys and GUIDs in getSafeConfig()', async () => {
    const { service } = buildService({
      apiKey: sampleApiVal,
      guid: sampleGuidVal,
      environment: 'sandbox',
    });

    const safe = await service.getSafeConfig('taxjar');

    expect(safe.apiKey).toBe('••••••••');
    expect(safe.hasApiKey).toBe(true);
    expect(safe.guid).toBe('••••••••');
    expect(safe.hasGuid).toBe(true);
    expect(safe.environment).toBe('sandbox');
    expect(JSON.stringify(safe)).not.toContain(sampleApiVal);
    expect(JSON.stringify(safe)).not.toContain(sampleGuidVal);
  });

  it('still returns decrypted secrets internally via getConfig() for provider calls', async () => {
    const { service } = buildService({ apiKey: sampleApiVal });

    const internalCfg = await service.getConfig('taxjar');
    expect(internalCfg.apiKey).toBe(sampleApiVal);
  });
});
