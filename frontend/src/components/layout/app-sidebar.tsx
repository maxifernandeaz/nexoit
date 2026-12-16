import {
  Building2,
  Laptop,
  LayoutDashboard,
  MailPlus,
  ShieldCheck,
  Ticket,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { NavLink } from 'react-router';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { NavIconName, NavItem } from '@/permissions/navigation';

interface AppSidebarProps {
  items: NavItem[];
  collapsed: boolean;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

const NAV_ICONS: Record<NavIconName, LucideIcon> = {
  dashboard: LayoutDashboard,
  organizations: Building2,
  users: Users,
  invitations: MailPlus,
  assets: Laptop,
  tickets: Ticket,
  maintenance: Wrench,
  audit: ShieldCheck,
};

interface NavGroupDefinition {
  id: string;
  label: string;
  itemIds: readonly string[];
}

const NAV_GROUPS: readonly NavGroupDefinition[] = [
  {
    id: 'platform',
    label: 'Plataforma',
    itemIds: ['dashboard', 'organizations', 'users', 'invitations'],
  },
  {
    id: 'operation',
    label: 'Operación',
    itemIds: ['assets', 'tickets', 'maintenance'],
  },
  {
    id: 'control',
    label: 'Control',
    itemIds: ['audit'],
  },
];

function groupNavItems(items: NavItem[]) {
  const assignedIds = new Set<string>();
  const groups = NAV_GROUPS.map((group) => {
    const groupItems = items.filter((item) => group.itemIds.includes(item.id));
    groupItems.forEach((item) => assignedIds.add(item.id));
    return {
      id: group.id,
      label: group.label,
      items: groupItems,
    };
  }).filter((group) => group.items.length > 0);

  const remaining = items.filter((item) => !assignedIds.has(item.id));
  if (remaining.length > 0) {
    groups.push({
      id: 'other',
      label: 'Otros',
      items: remaining,
    });
  }

  return groups;
}

function SidebarBrand({ collapsed }: { collapsed: boolean }) {
  return (
    <div
      className={cn(
        'flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4',
        collapsed && 'justify-center px-2',
      )}
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground shadow-xs">
        N
      </div>
      {!collapsed ? (
        <span className="text-base font-semibold tracking-tight text-white">
          NexoIT
        </span>
      ) : null}
    </div>
  );
}

function SidebarNavLinks({
  items,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const groups = groupNavItems(items);

  return (
    <div className="space-y-4">
      {groups.map((group, groupIndex) => (
        <div key={group.id} className="space-y-1">
          {!collapsed ? (
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-sidebar-muted uppercase">
              {group.label}
            </p>
          ) : groupIndex > 0 ? (
            <Separator className="mx-auto my-2 w-8 bg-sidebar-border" />
          ) : null}

          <ul className="flex flex-col gap-1">
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              const link = (
                <NavLink
                  to={item.to}
                  aria-label={item.label}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 hover:text-primary-foreground'
                        : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-white',
                      collapsed && 'justify-center px-2',
                    )
                  }
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {!collapsed ? (
                    <span className="truncate">{item.label}</span>
                  ) : null}
                </NavLink>
              );

              return (
                <li key={item.id}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function AppSidebar({
  items,
  collapsed,
  mobileOpen,
  onMobileOpenChange,
}: AppSidebarProps) {
  return (
    <>
      <aside
        aria-label="Navegación principal"
        className={cn(
          'hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar-bg text-sidebar-foreground transition-[width] duration-200 md:flex',
          collapsed ? 'w-16' : 'w-[248px]',
        )}
      >
        <SidebarBrand collapsed={collapsed} />

        <nav
          aria-label="Menú principal"
          className="flex-1 overflow-y-auto px-2.5 py-4"
        >
          <SidebarNavLinks items={items} collapsed={collapsed} />
        </nav>

        <div className="border-t border-sidebar-border px-3 py-3 text-center text-xs text-sidebar-muted">
          {collapsed ? 'NX' : 'NexoIT · Plataforma MSP'}
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="w-[264px] border-sidebar-border bg-sidebar-bg p-0 text-sidebar-foreground [&>button]:text-sidebar-foreground [&>button]:hover:text-white"
        >
          <SheetHeader className="border-b border-sidebar-border px-4 py-3 text-left">
            <SheetTitle className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-white">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground shadow-xs">
                N
              </span>
              NexoIT
            </SheetTitle>
            <SheetDescription className="sr-only">
              Menú de navegación principal
            </SheetDescription>
          </SheetHeader>
          <nav
            aria-label="Menú móvil"
            className="flex-1 overflow-y-auto px-2.5 py-4"
          >
            <SidebarNavLinks
              items={items}
              collapsed={false}
              onNavigate={() => onMobileOpenChange(false)}
            />
          </nav>
        </SheetContent>
      </Sheet>
    </>
  );
}
