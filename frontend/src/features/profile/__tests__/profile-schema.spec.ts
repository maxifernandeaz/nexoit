import { describe, expect, it } from 'vitest';
import {
  createChangePasswordSchema,
  updateProfileSchema,
} from '../schemas/profile-schema';

const context = {
  email: 'admin.user@nexoit.local',
  fullName: 'Álvaro Peña Gómez',
};

describe('updateProfileSchema', () => {
  it('acepta nombre válido y aplica trim', () => {
    const result = updateProfileSchema.safeParse({
      fullName: '  Nombre Válido  ',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.fullName).toBe('Nombre Válido');
    }
  });

  it('rechaza nombre corto, largo y con caracteres de control', () => {
    expect(updateProfileSchema.safeParse({ fullName: ' A ' }).success).toBe(
      false,
    );
    expect(
      updateProfileSchema.safeParse({ fullName: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(
      updateProfileSchema.safeParse({ fullName: 'Nom\u0000bre' }).success,
    ).toBe(false);
  });
});

describe('createChangePasswordSchema', () => {
  const schema = createChangePasswordSchema(context);

  const valid = {
    currentPassword: '  current-pass  ',
    newPassword: 'NuevaClave123!',
    confirmNewPassword: 'NuevaClave123!',
  };

  it('acepta contraseña válida preservando espacios (sin trim)', () => {
    const result = schema.safeParse({
      currentPassword: '  old pass  ',
      newPassword: '  NuevaClave123!  ',
      confirmNewPassword: '  NuevaClave123!  ',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.currentPassword).toBe('  old pass  ');
      expect(result.data.newPassword).toBe('  NuevaClave123!  ');
      expect(result.data.confirmNewPassword).toBe('  NuevaClave123!  ');
    }
  });

  it('rechaza confirmación distinta', () => {
    const result = schema.safeParse({ ...valid, confirmNewPassword: 'otra' });
    expect(result.success).toBe(false);
  });

  it('rechaza cuando es igual a la contraseña actual', () => {
    const result = schema.safeParse({
      currentPassword: 'IgualClave123!',
      newPassword: 'IgualClave123!',
      confirmNewPassword: 'IgualClave123!',
    });
    expect(result.success).toBe(false);
  });

  it('valida mínimo 12 puntos de código Unicode (emoji cuenta por punto de código)', () => {
    // 10 ASCII + 1 emoji = 11 code points (emoji es 2 unidades UTF-16 pero 1 code point)
    const eleven = 'Abcdefgh1!🙂';
    expect(Array.from(eleven).length).toBe(11);
    expect(new TextEncoder().encode(eleven).length).toBeGreaterThan(11);
    const elevenFail = schema.safeParse({
      ...valid,
      newPassword: eleven,
      confirmNewPassword: eleven,
    });
    expect(elevenFail.success).toBe(false);

    // 11 ASCII + 1 emoji = 12 code points
    const twelve = 'Abcdefghi1!🙂';
    expect(Array.from(twelve).length).toBe(12);
    const twelveOk = schema.safeParse({
      ...valid,
      newPassword: twelve,
      confirmNewPassword: twelve,
    });
    expect(twelveOk.success).toBe(true);
  });

  it('valida máximo 72 bytes UTF-8 con ASCII y multibyte', () => {
    const okAscii = 'A' + 'a'.repeat(60) + '1!234567890'; // 72 bytes
    expect(new TextEncoder().encode(okAscii).length).toBe(72);
    expect(
      schema.safeParse({
        ...valid,
        newPassword: okAscii,
        confirmNewPassword: okAscii,
      }).success,
    ).toBe(true);

    const over72Ascii = 'A' + 'a'.repeat(60) + '1!2345678901'; // 73 bytes
    expect(new TextEncoder().encode(over72Ascii).length).toBe(73);
    expect(
      schema.safeParse({
        ...valid,
        newPassword: over72Ascii,
        confirmNewPassword: over72Ascii,
      }).success,
    ).toBe(false);

    // multibyte: "á" es 2 bytes UTF-8 y 1 code point
    const multibyte = 'Aá1!' + 'a'.repeat(8) + 'á'.repeat(30); // 42 code points, 73 bytes
    expect(Array.from(multibyte).length).toBe(42);
    expect(new TextEncoder().encode(multibyte).length).toBe(73);
    expect(
      schema.safeParse({
        ...valid,
        newPassword: multibyte,
        confirmNewPassword: multibyte,
      }).success,
    ).toBe(false);
  });

  it('exige al menos 3 de 4 clases de caracteres', () => {
    const onlyLowerUpperDigit = 'Abcdefghijk1'; // no symbol
    // has upper, lower, digit = 3 classes -> ok
    expect(
      schema.safeParse({
        ...valid,
        newPassword: onlyLowerUpperDigit,
        confirmNewPassword: onlyLowerUpperDigit,
      }).success,
    ).toBe(true);

    const onlyTwoClasses = 'abcdefghijkl1'; // lower + digit = 2
    expect(
      schema.safeParse({
        ...valid,
        newPassword: onlyTwoClasses,
        confirmNewPassword: onlyTwoClasses,
      }).success,
    ).toBe(false);
  });

  it('acepta mayúsculas/minúsculas Unicode acentuadas como clases', () => {
    // Usa acentos para Lu/Ll pero evita tokens del nombre del contexto (Álvaro/Peña/Gómez)
    const accented = 'ÚnicaContraseña1';
    expect(/\p{Lu}/u.test(accented)).toBe(true);
    expect(/\p{Ll}/u.test(accented)).toBe(true);
    expect(
      schema.safeParse({
        ...valid,
        newPassword: accented,
        confirmNewPassword: accented,
      }).success,
    ).toBe(true);
  });

  it('rechaza contraseña que contiene email completo o parte local >= 3', () => {
    const withEmail = 'Xadmin.user@nexoit.local1!';
    expect(
      schema.safeParse({
        ...valid,
        newPassword: withEmail,
        confirmNewPassword: withEmail,
      }).success,
    ).toBe(false);

    const withLocal = 'Xadmin.user123!A';
    expect(
      schema.safeParse({
        ...valid,
        newPassword: withLocal,
        confirmNewPassword: withLocal,
      }).success,
    ).toBe(false);

    // parte local corta (<3) no bloquea por sí sola
    const shortLocalSchema = createChangePasswordSchema({
      email: 'ab@nexoit.local',
      fullName: 'Nombre Seguro',
    });
    // choose one that doesn't contain 'ab'
    const pwdNoAb = 'Xyzdefghij12!';
    expect(
      shortLocalSchema.safeParse({
        ...valid,
        newPassword: pwdNoAb,
        confirmNewPassword: pwdNoAb,
      }).success,
    ).toBe(true);
  });

  it('normaliza la comparación con toLowerCase de forma equivalente a toLocaleLowerCase', () => {
    const emailSchema = createChangePasswordSchema({
      email: 'USUARIO@NEXOIT.LOCAL',
      fullName: 'Nombre Seguro',
    });
    const withEmail = 'Xusuario@nexoit.local1!';
    expect('USUARIO@NEXOIT.LOCAL'.toLowerCase()).toBe(
      'USUARIO@NEXOIT.LOCAL'.toLocaleLowerCase(),
    );
    expect(
      emailSchema.safeParse({
        ...valid,
        newPassword: withEmail,
        confirmNewPassword: withEmail,
      }).success,
    ).toBe(false);
  });

  it('reporta una sola vez el mensaje de correo cuando la contraseña contiene el email completo', () => {
    const withEmail = 'Xadmin.user@nexoit.local1!';
    const result = schema.safeParse({
      ...valid,
      newPassword: withEmail,
      confirmNewPassword: withEmail,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const emailMessages = result.error.issues.filter(
        (issue) =>
          issue.message ===
          'La nueva contraseña no debe contener tu correo electrónico.',
      );
      expect(emailMessages).toHaveLength(1);
    }
  });

  it('rechaza tokens del nombre >= 3 e ignora tokens cortos', () => {
    // El token del contexto es "Álvaro" (acentuado); la comparación es case-insensitive con toLocaleLowerCase
    const withNameToken = 'MiClaveÁlvaro123!';
    expect(
      schema.safeParse({
        ...valid,
        newPassword: withNameToken,
        confirmNewPassword: withNameToken,
      }).success,
    ).toBe(false);

    const pwd = 'Xyzdefghij12!';
    const shortTokenSchema = createChangePasswordSchema({
      email: 'x@y.com',
      fullName: 'Al Pe',
    });
    // tokens: "Pe" length 2 ignored, "Al" length 2 ignored
    expect(
      shortTokenSchema.safeParse({
        ...valid,
        newPassword: pwd,
        confirmNewPassword: pwd,
      }).success,
    ).toBe(true);
  });

  it('preserva espacios en currentPassword (sin trim) y exige mínimo 1', () => {
    expect(schema.safeParse({ ...valid, currentPassword: '' }).success).toBe(
      false,
    );
    const res = schema.safeParse({ ...valid, currentPassword: ' ' });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.currentPassword).toBe(' ');
  });
});
