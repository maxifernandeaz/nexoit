import 'dotenv/config';
import { DataSource } from 'typeorm';
import { Asset } from './entities/asset.entity.js';
import { AuditLog } from './entities/audit-log.entity.js';
import { Invitation } from './entities/invitation.entity.js';
import { MaintenanceTask } from './entities/maintenance-task.entity.js';
import { Membership } from './entities/membership.entity.js';
import { Organization } from './entities/organization.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { TicketComment } from './entities/ticket-comment.entity.js';
import { Ticket } from './entities/ticket.entity.js';
import { User } from './entities/user.entity.js';
import { Init1794962942375 } from './migrations/1794962942375-Init.js';
import { CreateAssets1795866200000 } from './migrations/1795866200000-CreateAssets.js';
import { CreateTickets1795952600000 } from './migrations/1795952600000-CreateTickets.js';
import { CreateMaintenanceTasks1796039000000 } from './migrations/1796039000000-CreateMaintenanceTasks.js';
import { AddAuditLogsQueryIndexes1796125400000 } from './migrations/1796125400000-AddAuditLogsQueryIndexes.js';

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
    Asset,
    Ticket,
    TicketComment,
    MaintenanceTask,
  ],
  migrations: [
    Init1794962942375,
    CreateAssets1795866200000,
    CreateTickets1795952600000,
    CreateMaintenanceTasks1796039000000,
    AddAuditLogsQueryIndexes1796125400000,
  ],
  synchronize: false,
  migrationsRun: false,
  logging: false,
  migrationsTableName: 'migrations',
});
