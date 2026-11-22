import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { PasswordPolicyService } from './password-policy.service.js';

describe('PasswordPolicyService', () => {
  const service = new PasswordPolicyService();

  describe('Longitud mínima por puntos de código Unicode', () => {
    it('debe rechazar contraseñas con menos de 12 puntos de código', () => {
      // 11 caracteres ASCII
      const res = service.validate('Abcdef1234!');
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña debe tener al menos 12 caracteres.',
      );
    });

    it('debe rechazar una contraseña con 11 puntos de código aunque tenga 12 unidades UTF-16 (emoji)', () => {
      // '👋' es 1 punto de código (U+1F44B) pero 2 unidades UTF-16 en JS (.length === 2)
      // 'Abcdef123!' tiene 10 caracteres ASCII
      // 'Abcdef123!👋' tiene 10 + 1 = 11 puntos de código, pero .length === 12
      const pass = 'Abcdef123!👋';
      expect(pass.length).toBe(12);
      expect(Array.from(pass).length).toBe(11);

      const res = service.validate(pass);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña debe tener al menos 12 caracteres.',
      );
    });

    it('debe aceptar contraseñas con exactamente 12 puntos de código', () => {
      // 'Abcdef1234!👋' tiene 11 + 1 = 12 puntos de código
      const pass = 'Abcdef1234!👋';
      expect(Array.from(pass).length).toBe(12);
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });
  });

  describe('Límite exacto de 72 vs 73 bytes UTF-8', () => {
    it('debe aceptar una contraseña de exactamente 72 bytes UTF-8', () => {
      // 70 caracteres 'a' + 'A' + '1' = 72 caracteres ASCII (72 bytes)
      const pass72 = 'A1' + 'a'.repeat(70);
      expect(Buffer.byteLength(pass72, 'utf8')).toBe(72);
      expect(Array.from(pass72).length).toBe(72);

      const res = service.validate(pass72);
      expect(res.valid).toBe(true);
    });

    it('debe rechazar una contraseña de exactamente 73 bytes UTF-8', () => {
      const pass73 = 'A1' + 'a'.repeat(71);
      expect(Buffer.byteLength(pass73, 'utf8')).toBe(73);

      const res = service.validate(pass73);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña no debe superar los 72 bytes UTF-8.',
      );
    });

    it('debe calcular los bytes reales con caracteres multibyte', () => {
      // Carácter '€' ocupa 3 bytes UTF-8 y 1 punto de código.
      // 24 caracteres '€' = 24 puntos de código, pero 24 * 3 = 72 bytes.
      // Agregamos mayúscula y número para cumplir clases:
      // 'A1' (2 bytes) + 23 '€' (69 bytes) + 'b' (1 byte) = 72 bytes y 25 puntos de código
      const passMultibyte72 = 'A1b' + '€'.repeat(23);
      expect(Buffer.byteLength(passMultibyte72, 'utf8')).toBe(72);
      const res72 = service.validate(passMultibyte72);
      expect(res72.valid).toBe(true);

      // Ahora con un byte más (73 bytes):
      const passMultibyte73 = passMultibyte72 + 'c';
      expect(Buffer.byteLength(passMultibyte73, 'utf8')).toBe(73);
      const res73 = service.validate(passMultibyte73);
      expect(res73.valid).toBe(false);
      expect(res73.errors).toContain(
        'La contraseña no debe superar los 72 bytes UTF-8.',
      );
    });
  });

  describe('Clases de caracteres (al menos 3 de 4)', () => {
    it('debe aceptar combinación: Mayúscula + Minúscula + Dígito', () => {
      const pass = 'Abcdefghijkl123';
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('debe aceptar combinación: Mayúscula + Minúscula + Símbolo', () => {
      const pass = 'Abcdefghijkl!@#';
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('debe aceptar combinación: Mayúscula + Dígito + Símbolo', () => {
      const pass = 'ABCDEFGHIJKL123!';
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('debe aceptar combinación: Minúscula + Dígito + Símbolo', () => {
      const pass = 'abcdefghijkl123!';
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('debe aceptar las 4 clases simultáneas', () => {
      const pass = 'Abcdef123456!@#';
      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('debe rechazar cuando solo tiene 2 clases (ej. Mayúscula + Minúscula)', () => {
      const pass = 'Abcdefghijklmnop';
      const res = service.validate(pass);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña debe contener al menos 3 de las 4 clases de caracteres: mayúsculas, minúsculas, números y símbolos.',
      );
    });

    it('debe rechazar cuando solo tiene 2 clases (ej. Minúscula + Dígito)', () => {
      const pass = 'abcdefghijkl123';
      const res = service.validate(pass);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña debe contener al menos 3 de las 4 clases de caracteres: mayúsculas, minúsculas, números y símbolos.',
      );
    });

    it('debe rechazar cuando solo tiene 1 clase (ej. solo minúsculas)', () => {
      const pass = 'abcdefghijklmnop';
      const res = service.validate(pass);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña debe contener al menos 3 de las 4 clases de caracteres: mayúsculas, minúsculas, números y símbolos.',
      );
    });
  });

  describe('Rechazo por coincidencia con email y tokens del nombre', () => {
    const context = {
      email: 'juan.perez@nexoit.test',
      fullName: 'Juan Carlos Perez Gonzalez',
    };

    it('debe rechazar si contiene el email completo (case-insensitive)', () => {
      const pass = 'Clave123!juan.perez@nexoit.test';
      const res = service.validate(pass, context);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña no puede contener el correo electrónico del usuario.',
      );
    });

    it('debe rechazar si contiene la parte local del email (case-insensitive)', () => {
      const pass = 'Clave123!JUAN.PEREZ';
      const res = service.validate(pass, context);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain(
        'La contraseña no puede contener el nombre de usuario del correo electrónico.',
      );
    });

    it('debe rechazar si contiene un token del nombre de al menos 3 caracteres (case-insensitive)', () => {
      const pass1 = 'Segura123!Carlos';
      const res1 = service.validate(pass1, context);
      expect(res1.valid).toBe(false);
      expect(res1.errors).toContain(
        'La contraseña no puede contener partes del nombre del usuario.',
      );

      const pass2 = 'Segura123!GONZALEZ';
      const res2 = service.validate(pass2, context);
      expect(res2.valid).toBe(false);
      expect(res2.errors).toContain(
        'La contraseña no puede contener partes del nombre del usuario.',
      );
    });

    it('no debe rechazar tokens con menos de 3 caracteres (ej. "de", "la")', () => {
      const ctxShortTokens = {
        email: 'test@example.com',
        fullName: 'Ana De La Fuente',
      };
      // 'Clave123!de' contiene 'de' (2 caracteres), no debe rechazar por el token 'de'
      const pass = 'Clave123!devs';
      const res = service.validate(pass, ctxShortTokens);
      expect(res.valid).toBe(true);
    });
  });

  describe('Preservación sin trim()', () => {
    it('no debe recortar espacios al inicio ni al final de la contraseña', () => {
      // 10 caracteres alfanuméricos + 2 espacios (uno al inicio, uno al final) = 12 caracteres
      // Si se hiciera trim(), quedaría en 10 caracteres y fallaría.
      // El espacio cuenta como símbolo (no alfanumérico).
      const pass = ' Clave12345 ';
      expect(Array.from(pass).length).toBe(12);

      const res = service.validate(pass);
      expect(res.valid).toBe(true);
    });

    it('los espacios al inicio o final cuentan en el cálculo de longitud de bytes', () => {
      // Contraseña de 72 bytes con espacios
      const pass = '   ' + 'A1' + 'a'.repeat(64) + '   '; // 3 + 2 + 64 + 3 = 72 bytes
      expect(Buffer.byteLength(pass, 'utf8')).toBe(72);
      expect(service.validate(pass).valid).toBe(true);

      // Con un espacio más (73 bytes):
      const pass73 = pass + ' ';
      expect(Buffer.byteLength(pass73, 'utf8')).toBe(73);
      expect(service.validate(pass73).valid).toBe(false);
    });
  });

  describe('assertValid', () => {
    it('no lanza excepción ante una contraseña válida', () => {
      expect(() => service.assertValid('ClaveValida123!')).not.toThrow();
    });

    it('lanza BadRequestException con los errores ante una contraseña inválida', () => {
      expect(() => service.assertValid('corta')).toThrow(BadRequestException);
      try {
        service.assertValid('corta');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(BadRequestException);
        const res = (err as BadRequestException).getResponse();
        expect(res).toBeDefined();
      }
    });
  });
});
