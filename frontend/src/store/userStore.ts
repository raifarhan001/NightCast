import { create } from 'zustand';
import { apiFetch, Profile, Settings, setStoredToken } from '../lib/api';
import { syncUserDataWithCloud } from '../lib/sync';

interface UserState {
  user: any | null;
  activeProfile: Profile | null;
  profiles: Profile[];
  settings: Settings | null;
  loading: boolean;
  initialized: boolean;

  initialize: () => Promise<void>;
  setUser: (user: any | null) => void;
  setActiveProfile: (profile: Profile | null) => void;
  setProfiles: (profiles: Profile[]) => void;
  fetchProfiles: () => Promise<Profile[]>;
  updateSettings: (newSettings: Partial<Settings>) => Promise<void>;
  logout: () => Promise<void>;
}

let initPromise: Promise<void> | null = null;

function clearProfileCookie() {
  if (typeof document !== 'undefined') {
    const sec = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure; SameSite=None' : '; SameSite=Lax';
    document.cookie = `profile_id=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`;
  }
}

export const useUserStore = create<UserState>((set, get) => ({
  user: null,
  activeProfile: null,
  profiles: [],
  settings: null,
  loading: true,
  initialized: false,

  initialize: async () => {
    if (initPromise) {
      return initPromise;
    }

    initPromise = (async () => {
      try {
        const storedToken = typeof window !== 'undefined'
          ? (localStorage.getItem('nightcast_token') || localStorage.getItem('nightcast_access_token') || localStorage.getItem('vidking_access_token'))
          : null;
        const hasCookieToken = typeof document !== 'undefined' &&
          (document.cookie.includes('nightcast_token=') || document.cookie.includes('access_token='));
        const hasSessionMarker = typeof window !== 'undefined' && localStorage.getItem('nightcast_logged_in') === '1';
        if (!storedToken && !hasCookieToken && !hasSessionMarker) {
          set({ user: null, activeProfile: null, profiles: [], settings: null, loading: false, initialized: true });
          return;
        }

        const [user, rawProfiles] = await Promise.all([
          apiFetch('/api/auth/me'),
          apiFetch('/api/auth/profiles').catch(() => []),
        ]);
        if (!user || !user.id || !user.email) {
          throw new Error('Unauthenticated');
        }
        const profiles = Array.isArray(rawProfiles) ? rawProfiles : [];
        set({ user, profiles });

        const storedProfile = localStorage.getItem('active_profile');
        let active: Profile | null = null;
        if (storedProfile) {
          try {
            active = JSON.parse(storedProfile);
            if (active && !profiles.some((p: Profile) => p.id === active?.id)) {
              active = null;
            }
          } catch (_) {}
        }

        if (!active && profiles.length > 0) {
          active = profiles[0];
        }

        if (active) {
          get().setActiveProfile(active);
        }
      } catch (e: any) {
        const errMsg = e?.message || '';
        const isAuthFailure = errMsg.includes('Session expired') ||
                              errMsg.includes('Not authenticated') ||
                              errMsg.includes('Could not validate') ||
                              errMsg.includes('401') ||
                              errMsg.includes('Unauthorized') ||
                              errMsg.includes('Unauthenticated');
        if (isAuthFailure) {
          setStoredToken(null);
        }
        set({ user: null, activeProfile: null, profiles: [], settings: null });
      } finally {
        set({ loading: false, initialized: true });
        initPromise = null;
      }
    })();

    return initPromise;
  },

  setUser: (user) => set({ user }),

  setActiveProfile: (profile) => {
    if (profile) {
      localStorage.setItem('active_profile', JSON.stringify(profile));
      if (typeof document !== 'undefined') {
        const sec = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure; SameSite=None' : '; SameSite=Lax';
        document.cookie = `profile_id=${profile.id}; path=/; max-age=31536000${sec}`;
      }
      set({ activeProfile: profile });

      apiFetch('/api/auth/settings', {
        headers: { 'X-Profile-ID': profile.id },
      }).then((settings) => {
        set({ settings });
      }).catch(() => {});

      syncUserDataWithCloud(profile.id).catch(() => {});
    } else {
      localStorage.removeItem('active_profile');
      clearProfileCookie();
      set({ activeProfile: null, settings: null });
    }
  },

  setProfiles: (profiles) => set({ profiles }),

  fetchProfiles: async () => {
    try {
      const rawProfiles = await apiFetch('/api/auth/profiles');
      const profiles = Array.isArray(rawProfiles) ? rawProfiles : [];
      set({ profiles });
      return profiles;
    } catch (_) {
      set({ profiles: [] });
      return [];
    }
  },

  updateSettings: async (newSettings) => {
    const { activeProfile } = get();
    if (!activeProfile) return;

    try {
      const updated = await apiFetch('/api/auth/settings', {
        method: 'PUT',
        headers: { 'X-Profile-ID': activeProfile.id },
        body: JSON.stringify(newSettings),
      });
      set({ settings: updated });
    } catch (e) {
      console.error('Failed to update settings:', e);
    }
  },

  logout: async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (_) {}

    const { activeProfile } = get();
    if (typeof window !== 'undefined') {
      if (activeProfile?.id) {
        localStorage.removeItem(`nightcast_cw_${activeProfile.id}`);
        localStorage.removeItem(`nightcast_watchlist_${activeProfile.id}`);
        localStorage.removeItem(`nightcast_dismissed_cw_${activeProfile.id}`);
      }
      localStorage.removeItem('nightcast_cw_guest');
      localStorage.removeItem('nightcast_watchlist_guest');
      localStorage.removeItem('active_profile');
      localStorage.removeItem('nightcast_watchlist');
      localStorage.removeItem('nightcast_dismissed_cw');
      clearProfileCookie();
      window.dispatchEvent(new CustomEvent('nightcast:progress-update', { detail: { clearedAll: true } }));
      window.dispatchEvent(new CustomEvent('nightcast:watchlist-update'));
      window.dispatchEvent(new CustomEvent('nightcast:auth-reset'));
    }

    setStoredToken(null);
    get().setActiveProfile(null);
    set({ user: null, profiles: [], settings: null });

    if (typeof window !== 'undefined') {
      const pathname = window.location.pathname;
      if (pathname.startsWith('/profile') || pathname.startsWith('/admin')) {
        const returnUrl = encodeURIComponent(pathname + window.location.search);
        window.location.href = `/login?redirect=${returnUrl}`;
      }
    }
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('nightcast:auth-expired', () => {
    localStorage.removeItem('active_profile');
    clearProfileCookie();
    useUserStore.setState({ user: null, activeProfile: null, profiles: [], settings: null });
    window.dispatchEvent(new CustomEvent('nightcast:auth-reset'));
  });
}
