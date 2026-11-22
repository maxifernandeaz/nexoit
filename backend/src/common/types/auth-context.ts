import { Role } from '../../database/entities/enums.js';

export type AuthContext = {
  userId: string;
  sessionId: string | null; // RefreshToken.id de la sesión por cookie
  familyId: string | null;
  orgId: string | null;
  mspId: string | null;
  role: Role | null; // rol efectivo, nunca el del claim sin validar
  platformRole: Role | null;
  sessionVersion: number;
};
