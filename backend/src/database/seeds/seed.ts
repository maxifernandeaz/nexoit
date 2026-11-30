import 'dotenv/config';
import AppDataSource from '../data-source.js';
import { seedAssets } from './data/assets.seed.js';
import { seedAuditLogs } from './data/audit.seed.js';
import { seedMaintenanceTasks } from './data/maintenance.seed.js';
import { seedOrganizations } from './data/organizations.seed.js';
import { seedTicketsAndComments } from './data/tickets.seed.js';
import { seedUsersMembershipsAndInvitations } from './data/users-memberships.seed.js';
import {
  SEED_INVITE_TOKEN_PENDING,
  type SeedCounter,
  assertNotTestDatabase,
  assertSafeSeedEnvironment,
} from './seed-helpers.js';

async function main(): Promise<void> {
  assertSafeSeedEnvironment();

  try {
    await AppDataSource.initialize();
    await assertNotTestDatabase(AppDataSource);

    const hasPendingMigrations = await AppDataSource.showMigrations();
    if (hasPendingMigrations) {
      throw new Error(
        'Hay migraciones pendientes en la base de datos. Ejecutá "npm run migration:run" antes de correr el seed.',
      );
    }

    const counters = await AppDataSource.transaction(async (manager) => {
      const { organizations, counter: orgCounter } =
        await seedOrganizations(manager);

      const { users, counters: userCounters } =
        await seedUsersMembershipsAndInvitations(manager, organizations);

      const { assets, counter: assetCounter } = await seedAssets(
        manager,
        organizations,
        users,
      );

      const { tickets, counters: ticketCounters } =
        await seedTicketsAndComments(manager, organizations, users, assets);

      const { tasks, counter: maintenanceCounter } =
        await seedMaintenanceTasks(manager, organizations, users, assets);

      const { counter: auditCounter } = await seedAuditLogs(
        manager,
        organizations,
        users,
        assets,
        tickets,
        tasks,
      );

      const allCounters: SeedCounter[] = [
        orgCounter,
        ...userCounters,
        assetCounter,
        ...ticketCounters,
        maintenanceCounter,
        auditCounter,
      ];

      return allCounters;
    });

    console.log('\nResumen de seed:');
    console.table(counters);

    console.log('\nCredenciales de prueba:');
    console.table([
      {
        email: 'platform.admin@nexoit.local',
        role: 'PLATFORM_ADMIN',
        organizations: '(plataforma)',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'msp.admin@alpha.local',
        role: 'MSP_ADMIN',
        organizations: 'nexoit-msp-alpha',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'msp.tech@alpha.local',
        role: 'MSP_TECHNICIAN',
        organizations: 'nexoit-msp-alpha',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'client.admin@acme.local',
        role: 'CLIENT_ADMIN',
        organizations: 'client-acme-ar',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'client.user@acme.local',
        role: 'CLIENT_USER',
        organizations: 'client-acme-ar',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'multi.org@nexoit.local',
        role: 'MSP_TECHNICIAN / CLIENT_ADMIN',
        organizations: 'nexoit-msp-alpha, client-clinica-sur',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
      {
        email: 'msp.admin@beta.local',
        role: 'MSP_ADMIN',
        organizations: 'nexoit-msp-beta',
        password: '(ver SEED_DEFAULT_PASSWORD en .env)',
      },
    ]);

    console.log(
      `\nToken de invitación PENDING para /api/invitations/preview: ${SEED_INVITE_TOKEN_PENDING}`,
    );
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

main().catch((error: unknown) => {
  console.error('Error al ejecutar db:seed:', error);
  process.exitCode = 1;
});
