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

function SidebarNavLinks({
  items,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const Icon = NAV_ICONS[item.icon];
        const link = (
          <NavLink
            to={item.to}
            aria-label={item.label}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                'hover:bg-accent hover:text-accent-foreground',
                isActive
                  ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground'
                  : 'text-text-secondary',
                collapsed && 'justify-center px-2',
              )
            }
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="truncate">{item.label}</span> : null}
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
          'hidden shrink-0 flex-col border-r border-border bg-bg-surface transition-[width] duration-200 md:flex',
          collapsed ? 'w-16' : 'w-[248px]',
        )}
      >
        <div
          className={cn(
            'flex h-14 items-center border-b border-border px-4',
            collapsed && 'justify-center px-2',
          )}
        >
          <span className="font-code text-base font-bold tracking-tight text-text-primary">
            {collapsed ? 'NX' : 'NexoIT'}
          </span>
        </div>

        <nav
          aria-label="Menú principal"
          className="flex-1 overflow-y-auto px-2 py-3"
        >
          <SidebarNavLinks items={items} collapsed={collapsed} />
        </nav>

        <Separator />
        <div className="p-3 text-center text-xs text-text-secondary">
          {collapsed ? 'v0.1' : 'NexoIT MSP SaaS'}
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="w-[264px] p-0">
          <SheetHeader className="border-b border-border px-4 py-3.5 text-left">
            <SheetTitle className="font-code text-base font-bold tracking-tight">
              NexoIT
            </SheetTitle>
            <SheetDescription className="sr-only">
              Menú de navegación principal
            </SheetDescription>
          </SheetHeader>
          <nav
            aria-label="Menú móvil"
            className="flex-1 overflow-y-auto px-2 py-3"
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
