import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateReportDto } from './dto';

describe('PdfTemplates security (ADV-283)', () => {
  it('rejects path traversal in CreateReportDto.slug', async () => {
    const dto = plainToInstance(CreateReportDto, {
      name: 'Malicious Theme',
      slug: 'theme-../../escape',
      template: '= Hello',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'slug')).toBe(true);
  });

  it('accepts valid lowercase hyphenated slug in CreateReportDto', async () => {
    const dto = plainToInstance(CreateReportDto, {
      name: 'Clean Theme',
      slug: 'theme-corporate-2026',
      template: '= Hello',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
