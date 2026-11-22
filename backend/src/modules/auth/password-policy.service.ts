import { BadRequestException, Injectable } from '@nestjs/common';

export type PasswordPolicyContext = {
  email?: string | null;
  fullName?: string | null;
};

export type PasswordValidationResult = {
  valid: boolean;
  errors: string[];
};

export const PASSWORD_MIN_CODE_POINTS = 12;
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_CLASSES = 3;
export const USER_TOKEN_MIN_LENGTH = 3;

@Injectable()
export class PasswordPolicyService {
  validate(
    password: string,
    context?: PasswordPolicyContext,
  ): PasswordValidationResult {
    const errors: string[] = [];

    // 1. Longitud mínima en puntos de código Unicode (no UTF-16 code units)
    const codePointLength = Array.from(password).length;
    if (codePointLength < PASSWORD_MIN_CODE_POINTS) {
      errors.push(
        `La contraseña debe tener al menos ${PASSWORD_MIN_CODE_POINTS} caracteres.`,
      );
    }

    // 2. Longitud máxima en bytes UTF-8 (límite efectivo de bcrypt)
    const byteLength = Buffer.byteLength(password, 'utf8');
    if (byteLength > PASSWORD_MAX_BYTES) {
      errors.push(
        `La contraseña no debe superar los ${PASSWORD_MAX_BYTES} bytes UTF-8.`,
      );
    }

    // 3. Al menos 3 de 4 clases de caracteres: mayúscula, minúscula, dígito y símbolo
    const hasUpper = /[A-Z]/.test(password) || /\p{Lu}/u.test(password);
    const hasLower = /[a-z]/.test(password) || /\p{Ll}/u.test(password);
    const hasDigit = /[0-9]/.test(password) || /\p{Nd}/u.test(password);
    const hasSymbol = /[^\p{L}\p{N}]/u.test(password);

    const activeClasses = [hasUpper, hasLower, hasDigit, hasSymbol].filter(
      Boolean,
    ).length;

    if (activeClasses < PASSWORD_MIN_CLASSES) {
      errors.push(
        'La contraseña debe contener al menos 3 de las 4 clases de caracteres: mayúsculas, minúsculas, números y símbolos.',
      );
    }

    // 4. Rechazar coincidencias con email y tokens del nombre del usuario (case-insensitive)
    if (context) {
      const passwordLower = password.toLowerCase();

      if (context.email) {
        const normalizedEmail = context.email.trim().toLowerCase();
        if (
          normalizedEmail.length >= USER_TOKEN_MIN_LENGTH &&
          passwordLower.includes(normalizedEmail)
        ) {
          errors.push(
            'La contraseña no puede contener el correo electrónico del usuario.',
          );
        }

        const localPart = normalizedEmail.split('@')[0];
        if (
          localPart &&
          localPart.length >= USER_TOKEN_MIN_LENGTH &&
          passwordLower.includes(localPart)
        ) {
          errors.push(
            'La contraseña no puede contener el nombre de usuario del correo electrónico.',
          );
        }
      }

      if (context.fullName) {
        const tokens = context.fullName
          .split(/[\s,.-]+/)
          .map((t) => t.trim().toLowerCase())
          .filter((t) => t.length >= USER_TOKEN_MIN_LENGTH);

        const matchedTokens = tokens.filter((token) =>
          passwordLower.includes(token),
        );

        if (matchedTokens.length > 0) {
          errors.push(
            'La contraseña no puede contener partes del nombre del usuario.',
          );
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  assertValid(password: string, context?: PasswordPolicyContext): void {
    const result = this.validate(password, context);
    if (!result.valid) {
      throw new BadRequestException(result.errors);
    }
  }
}
