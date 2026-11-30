import { createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';

const BCRYPT_ROUNDS = 12;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MIN_SEED_PASSWORD_LENGTH = 12;
const MAX_SEED_PASSWORD_BYTES = 72;

function deriveDevInviteToken(label: string): string {
  return createHash('sha256').update(label, 'utf8').digest('base64url');
}

export const SEED_INVITE_TOKEN_PENDING = deriveDevInviteToken(
  'nexoit-local-dev-invite-pending-v1',
);
export const SEED_INVITE_TOKEN_EXPIRED = deriveDevInviteToken(
  'nexoit-local-dev-invite-expired-v1',
);

export function getSeedDefaultPassword(): string {
  const value = process.env.SEED_DEFAULT_PASSWORD;
  if (!value || value.trim().length === 0 || value.length < MIN_SEED_PASSWORD_LENGTH) {
    throw new Error(
      `Operación abortada: SEED_DEFAULT_PASSWORD debe configurarse en backend/.env con al menos ${MIN_SEED_PASSWORD_LENGTH} caracteres.`,
    );
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_SEED_PASSWORD_BYTES) {
    throw new Error(
      `Operación abortada: SEED_DEFAULT_PASSWORD no puede superar los ${MAX_SEED_PASSWORD_BYTES} bytes UTF-8. Configurala en backend/.env.`,
    );
  }
  return value;
}

export type SeedCounter = {
  entity: string;
  created: number;
  skipped: number;
};

export const SEED_UUIDS = {
  ticketComments: {
    tkt1PublicClient: '11111111-1111-4111-8111-111111111101',
    tkt1InternalTech: '11111111-1111-4111-8111-111111111102',
    tkt2InternalTech: '11111111-1111-4111-8111-111111111103',
    tkt3PublicTech: '11111111-1111-4111-8111-111111111104',
    tkt1PublicTechResolve: '11111111-1111-4111-8111-111111111105',
    tkt2PublicClient: '11111111-1111-4111-8111-111111111106',
    tkt2PublicTech: '11111111-1111-4111-8111-111111111107',
    tkt3InternalAdmin: '11111111-1111-4111-8111-111111111108',
    tkt4PublicClient: '11111111-1111-4111-8111-111111111109',
    tkt4InternalTech: '11111111-1111-4111-8111-111111111110',
    tkt5PublicTech: '11111111-1111-4111-8111-111111111111',
    tkt5PublicClientConfirm: '11111111-1111-4111-8111-111111111112',
    tkt6PublicClient: '11111111-1111-4111-8111-111111111113',
    tkt6InternalTech: '11111111-1111-4111-8111-111111111114',
    tkt7PublicTech: '11111111-1111-4111-8111-111111111115',
    tkt8PublicClient: '11111111-1111-4111-8111-111111111116',
    tkt10PublicClient: '11111111-1111-4111-8111-111111111117',
    tkt10InternalTech: '11111111-1111-4111-8111-111111111118',
    tkt11PublicTech: '11111111-1111-4111-8111-111111111119',
    tktBeta1PublicAdmin: '11111111-1111-4111-8111-111111111120',
  },
  auditLogs: {
    orgAlphaCreated: '22222222-2222-4222-8222-222222222201',
    orgAcmeCreated: '22222222-2222-4222-8222-222222222202',
    assetServerCreated: '22222222-2222-4222-8222-222222222203',
    ticketCreated: '22222222-2222-4222-8222-222222222204',
    ticketInternalComment: '22222222-2222-4222-8222-222222222205',
    ticketPublicComment: '22222222-2222-4222-8222-222222222206',
    maintenanceCreated: '22222222-2222-4222-8222-222222222207',
    invitationCreated: '22222222-2222-4222-8222-222222222208',
    orgClinicaCreated: '22222222-2222-4222-8222-222222222209',
    orgTextilCreated: '22222222-2222-4222-8222-222222222210',
    orgTextilSuspended: '22222222-2222-4222-8222-222222222211',
    orgBetaCreated: '22222222-2222-4222-8222-222222222212',
    orgBetaUnoCreated: '22222222-2222-4222-8222-222222222213',
    authLoginAlphaAdmin: '22222222-2222-4222-8222-222222222214',
    authLoginAcmeAdmin: '22222222-2222-4222-8222-222222222215',
    authLoginBetaAdmin: '22222222-2222-4222-8222-222222222216',
    invitationAcmeExpired: '22222222-2222-4222-8222-222222222217',
    assetFirewallCreated: '22222222-2222-4222-8222-222222222218',
    assetClinicaSrvCreated: '22222222-2222-4222-8222-222222222219',
    assetBetaLapCreated: '22222222-2222-4222-8222-222222222220',
    ticketAcme2Created: '22222222-2222-4222-8222-222222222221',
    ticketAcme1StatusChanged: '22222222-2222-4222-8222-222222222222',
    ticketAcme2InternalComment: '22222222-2222-4222-8222-222222222223',
    maintenanceAcmeCompleted: '22222222-2222-4222-8222-222222222224',
    maintenanceClinicaCompleted: '22222222-2222-4222-8222-222222222225',
  },
} as const;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function hashInvitationToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function daysFromNow(offsetDays: number): Date {
  return new Date(Date.now() + offsetDays * MS_PER_DAY);
}

export function assertSafeSeedEnvironment(): void {
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv === 'production') {
    throw new Error(
      'Operación abortada: db:seed no puede ejecutarse con NODE_ENV=production.',
    );
  }
  if (nodeEnv === 'test') {
    throw new Error(
      'Operación abortada: db:seed no puede ejecutarse con NODE_ENV=test.',
    );
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || databaseUrl.trim() === '') {
    throw new Error(
      'Operación abortada: DATABASE_URL no está definida en el entorno.',
    );
  }

  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (testDatabaseUrl && databaseUrl === testDatabaseUrl) {
    throw new Error(
      'Operación abortada: DATABASE_URL coincide con TEST_DATABASE_URL.',
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    throw new Error('Operación abortada: DATABASE_URL no es una URL válida.');
  }

  const dbName = parsedUrl.pathname.replace(/^\//, '');
  if (!dbName) {
    throw new Error(
      'Operación abortada: DATABASE_URL no especifica una base de datos.',
    );
  }

  if (dbName === 'nexoit_test') {
    throw new Error(
      'Operación abortada: DATABASE_URL apunta a la base de datos de pruebas "nexoit_test".',
    );
  }

  getSeedDefaultPassword();
}

export async function assertNotTestDatabase(
  dataSource: DataSource,
): Promise<void> {
  const rows = (await dataSource.query(
    'SELECT current_database() AS db',
  )) as Array<{ db?: unknown }>;

  const currentDb =
    Array.isArray(rows) && typeof rows[0]?.db === 'string'
      ? rows[0].db
      : null;

  if (currentDb === 'nexoit_test') {
    throw new Error(
      'Operación abortada: la conexión activa apunta a la base de datos de pruebas "nexoit_test".',
    );
  }
}
