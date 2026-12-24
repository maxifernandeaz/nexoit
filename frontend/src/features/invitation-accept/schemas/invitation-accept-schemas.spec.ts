import { describe, expect, it } from 'vitest';
import { existingAccountSchema } from './existing-account-schema';
import { createNewAccountSchema } from './new-account-schema';
import { isValidInvitationToken, manualTokenSchema } from './token-schema';

describe('token-schema', () => {
  const validToken = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';

  it('acepta tokens base64url de 43 caracteres y recorta espacios en pegado manual', () => {
    expect(isValidInvitationToken(validToken)).toBe(true);
    const parsed = manualTokenSchema.safeParse({
      token: `  ${validToken}  `,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.token).toBe(validToken);
    }
  });

  it('rechaza tokens con longitud o caracteres inválidos', () => {
    expect(isValidInvitationToken('corto')).toBe(false);
    expect(isValidInvitationToken(`${'a'.repeat(42)}=`)).toBe(false);
    const parsed = manualTokenSchema.safeParse({ token: 'invalido' });
    expect(parsed.success).toBe(false);
  });
});

describe('createNewAccountSchema', () => {
  const schema = createNewAccountSchema({ email: 'ana@acme.com' });

  it('acepta datos válidos y recorta fullName sin recortar password', () => {
    const parsed = schema.safeParse({
      fullName: '  Ana García  ',
      password: '  ClaveSegura!2026  ',
      confirmPassword: '  ClaveSegura!2026  ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.fullName).toBe('Ana García');
      expect(parsed.data.password).toBe('  ClaveSegura!2026  ');
    }
  });

  it('rechaza contraseña que viola política (longitud, clases, email o nombre) o confirmación distinta', () => {
    const weak = schema.safeParse({
      fullName: 'Ana García',
      password: 'ana',
      confirmPassword: 'otra',
    });
    expect(weak.success).toBe(false);

    const withEmail = schema.safeParse({
      fullName: 'María López',
      password: 'Clave_ana@acme.com_2026!',
      confirmPassword: 'Clave_ana@acme.com_2026!',
    });
    expect(withEmail.success).toBe(false);

    const withName = schema.safeParse({
      fullName: 'Carlos Pérez',
      password: 'ClaveCarlos!2026',
      confirmPassword: 'ClaveCarlos!2026',
    });
    expect(withName.success).toBe(false);
  });
});

describe('existingAccountSchema', () => {
  it('acepta contraseña actual sin reglas de complejidad ni trim', () => {
    const parsed = existingAccountSchema.safeParse({
      password: '  123  ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.password).toBe('  123  ');
    }
  });

  it('rechaza contraseña vacía', () => {
    const parsed = existingAccountSchema.safeParse({ password: '' });
    expect(parsed.success).toBe(false);
  });
});
