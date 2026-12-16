import { Link } from 'react-router';
import { ArrowRightIcon } from 'lucide-react';
import type { DashboardOrganizationsSummary } from '@/api/generated';
import { Badge } from '@/components/ui/badge';
import { buildOrganizationsLink } from '../lib/dashboard-links';
import {
  DashboardBreakdownCard,
  type DashboardBreakdownItem,
} from './dashboard-breakdown-card';

interface DashboardOrganizationsSectionProps {
  organizations: DashboardOrganizationsSummary;
  canReadOrganizations: boolean;
}

export function DashboardOrganizationsSection({
  organizations,
  canReadOrganizations,
}: DashboardOrganizationsSectionProps) {
  const items: DashboardBreakdownItem[] = [
    {
      key: 'ACTIVE',
      label: 'Activas',
      count: organizations.active,
      barColorClass: 'bg-emerald-500',
      href: canReadOrganizations ? buildOrganizationsLink('ACTIVE') : undefined,
    },
    {
      key: 'SUSPENDED',
      label: 'Suspendidas',
      count: organizations.suspended,
      barColorClass: 'bg-amber-500',
      href: canReadOrganizations
        ? buildOrganizationsLink('SUSPENDED')
        : undefined,
    },
  ];

  const headerAction = canReadOrganizations ? (
    <Link
      to={buildOrganizationsLink()}
      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
    >
      Ver todas
      <ArrowRightIcon className="size-3.5" aria-hidden="true" />
    </Link>
  ) : null;

  return (
    <DashboardBreakdownCard
      title="Organizaciones cliente"
      description="Estado de las empresas administradas por el MSP"
      total={organizations.total}
      items={items}
      headerAction={headerAction}
      badges={
        <>
          <Badge variant="secondary">Total: {organizations.total}</Badge>
          <Badge
            variant="outline"
            className="border-emerald-200 bg-emerald-50 text-emerald-700"
          >
            Activas: {organizations.active}
          </Badge>
          <Badge
            variant="outline"
            className="border-amber-200 bg-amber-50 text-amber-700"
          >
            Suspendidas: {organizations.suspended}
          </Badge>
        </>
      }
      emptyMessage="Aún no hay organizaciones cliente registradas."
    />
  );
}
