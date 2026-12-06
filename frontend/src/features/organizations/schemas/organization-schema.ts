import { z } from 'zod';

export const ORGANIZATION_NAME_MIN = 2;
export const ORGANIZATION_NAME_MAX = 120;
export const ORGANIZATION_SLUG_MIN = 3;
export const ORGANIZATION_SLUG_MAX = 60;
export const ORGANIZATION_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;

const organizationNameField = z
  .string()
  .trim()
  .min(
    ORGANIZATION_NAME_MIN,
    `El nombre debe tener al menos ${ORGANIZATION_NAME_MIN} caracteres`,
  )
  .max(
    ORGANIZATION_NAME_MAX,
    `El nombre no puede superar los ${ORGANIZATION_NAME_MAX} caracteres`,
  )
  .regex(
    NO_CONTROL_CHARACTERS_REGEX,
    'El nombre contiene caracteres de control no permitidos',
  );

const organizationSlugField = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .pipe(
    z
      .string()
      .min(
        ORGANIZATION_SLUG_MIN,
        `El slug debe tener al menos ${ORGANIZATION_SLUG_MIN} caracteres`,
      )
      .max(
        ORGANIZATION_SLUG_MAX,
        `El slug no puede superar los ${ORGANIZATION_SLUG_MAX} caracteres`,
      )
      .regex(
        ORGANIZATION_SLUG_REGEX,
        'El slug solo puede contener letras minúsculas, números y guiones internos',
      ),
  );

export const createOrganizationSchema = z.object({
  name: organizationNameField,
  slug: organizationSlugField,
});

export const updateOrganizationSchema = z.object({
  name: organizationNameField,
  slug: organizationSlugField,
});

export type CreateOrganizationFormValues = z.infer<
  typeof createOrganizationSchema
>;
export type UpdateOrganizationFormValues = z.infer<
  typeof updateOrganizationSchema
>;

export function slugifyOrganizationName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ORGANIZATION_SLUG_MAX)
    .replace(/-+$/, '');
}
