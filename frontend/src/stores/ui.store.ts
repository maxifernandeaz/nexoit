import { create } from 'zustand';

export interface ContextBannerState {
  variant: 'warning' | 'danger' | 'info';
  title: string;
  description?: string;
}

export interface UiState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  contextBanner: ContextBannerState | null;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setContextBanner: (banner: ContextBannerState | null) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  mobileNavOpen: false,
  contextBanner: null,

  setSidebarCollapsed: (collapsed) =>
    set({
      sidebarCollapsed: collapsed,
    }),

  toggleSidebarCollapsed: () =>
    set((state) => ({
      sidebarCollapsed: !state.sidebarCollapsed,
    })),

  setMobileNavOpen: (open) =>
    set({
      mobileNavOpen: open,
    }),

  setContextBanner: (banner) =>
    set({
      contextBanner: banner,
    }),
}));
