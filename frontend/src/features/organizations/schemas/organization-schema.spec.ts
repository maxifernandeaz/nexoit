import { describe, expect, it } from 'vitest';
import {
  createOrganizationSchema,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_SLUG_MAX,
  slugifyOrganizationName,
  updateOrganizationSchema,
} from './organization-schema';

describe('organization-schema', () => {
  describe('slugifyOrganizationName', () => {
    it('normaliza acentos, convierte a minúsculas y reemplaza separadores por guiones', () => {
      expect(slugifyOrganizationName('  Clínica San Martín & Asoc.  ')).toBe(
        'clinica-san-martin-asoc',
      );
      expect(slugifyOrganizationName('Ñandú Tech 2026!')).toBe(
        'nandu-tech-2026',
      );
    });

    it('trunca a 60 caracteres y recorta un guion final colgante', () => {
      const longName = `${'a'.repeat(59)} bbbbb`;
      const slug = slugifyOrganizationName(longName);

      expect(slug.length).toBeLessThanOrEqual(ORGANIZATION_SLUG_MAX);
      expect(slug).toBe('a'.repeat(59));
      expect(slug.endsWith('-')).toBe(false);
    });

    it('devuelve cadena vacía si no hay caracteres alfanuméricos', () => {
      expect(slugifyOrganizationName('--- !!! ---')).toBe('');
    });
  });

  describe('createOrganizationSchema y updateOrganizationSchema', () => {
    it('valida y normaliza name (trim) y slug (trim + lowercase)', () => {
      const parsed = createOrganizationSchema.parse({
        name: '  Acme Corp  ',
        slug: '  ACME-Corp-01  ',
      });

      expect(parsed).toEqual({
        name: 'Acme Corp',
        slug: 'acme-corp-01',
      });

      expect(
        updateOrganizationSchema.parse({
          name: '  Acme Corp  ',
          slug: '  ACME-Corp-01  ',
        }),
      ).toEqual(parsed);
    });

    it('rechaza nombres cortos, largos o con caracteres de control', () => {
      expect(
        createOrganizationSchema.safeParse({ name: ' A ', slug: 'acme' })
          .success,
      ).toBe(false);

      expect(
        createOrganizationSchema.safeParse({
          name: 'A'.repeat(ORGANIZATION_NAME_MAX + 1),
          slug: 'acme',
        }).success,
      ).toBe(false);

      expect(
        createOrganizationSchema.safeParse({
          name: 'Acme\nCorp',
          slug: 'acme',
        }).success,
      ).toBe(false);
    });

    it('rechaza slugs inválidos (cortos, largos, con espacios o guiones externos/dobles)', () => {
      for (const invalidSlug of [
        'ab',
        'a'.repeat(ORGANIZATION_SLUG_MAX + 1),
        '-acme',
        'acme-',
        'acme--corp',
        'acme corp',
        'acme_corp',
      ]) {
        expect(
          createOrganizationSchema.safeParse({
            name: 'Acme Corp',
            slug: invalidSlug,
          }).success,
        ).toBe(false);
      }
    });
  });
});
