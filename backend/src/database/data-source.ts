import 'dotenv/config';
import { DataSource } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity.js';
import { Invitation } from './entities/invitation.entity.js';
import { Membership } from './entities/membership.entity.js';
import { Organization } from './entities/organization.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { User } from './entities/user.entity.js';
import { Init1794962942375 } from './migrations/1794962942375-Init.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    'DATABASE_URL is not defined. Copy backend/.env.example to backend/.env and set it.',
  );
}

export default new DataSource({
  type: 'postgres',
  url: databaseUrl,
  schema: 'public',
  entities: [
    User,
    Organization,
    Membership,
    Invitation,
    RefreshToken,
    AuditLog,
  ],
  migrations: [Init1794962942375],
  synchronize: false,
  migrationsRun: false,
  logging: false,
  migrationsTableName: 'migrations',
});
