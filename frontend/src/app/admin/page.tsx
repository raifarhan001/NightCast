'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUserStore } from '../../store/userStore';
import { apiFetch, UserStats, UserAccount, SystemLog } from '../../lib/api';
import { AdminErrorBoundary } from '../../components/shared/ErrorBoundaries';
import { ShieldAlert, Users, Film, MessageSquare, Heart, Terminal, Settings as SettingsIcon } from 'lucide-react';

function AdminPage() {
  const user = useUserStore((s) => s.user);
  const initialized = useUserStore((s) => s.initialized);
  const loading = useUserStore((s) => s.loading);

  const isAdmin = Boolean(user?.is_admin);

  const { data: stats = {} as UserStats, isLoading: statsLoading } = useQuery<UserStats>({
    queryKey: ['admin-stats'],
    queryFn: () => apiFetch('/api/admin/stats'),
    enabled: isAdmin,
  });

  const { data: usersList = [], isLoading: usersLoading } = useQuery<UserAccount[]>({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch('/api/admin/users'),
    enabled: isAdmin,
  });

  const { data: logs = [] } = useQuery<SystemLog[]>({
    queryKey: ['admin-logs'],
    queryFn: () => apiFetch('/api/admin/logs'),
    enabled: isAdmin,
  });

  const { data: health } = useQuery<any>({
    queryKey: ['admin-health'],
    queryFn: () => apiFetch('/api/v1/health'),
    enabled: isAdmin,
    refetchInterval: 10000,
  });

  if (!initialized || loading) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B] flex justify-center items-center pt-24">
        <div className="w-8 h-8 rounded-full border-2 border-[#39AEA9] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!user || !user.is_admin) {
    return (
      <div className="max-w-md mx-auto px-6 pt-32 pb-24 text-center space-y-5">
        <div className="w-16 h-16 rounded-3xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)]">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-white font-display">Access restricted</h1>
          <p className="text-xs text-[#8FA8AD] leading-relaxed">
            You do not have administrative privileges. Please log in with an administrator account.
          </p>
        </div>
      </div>
    );
  }

  if (statsLoading || usersLoading) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B] flex justify-center items-center pt-24">
        <div className="w-8 h-8 rounded-full border-2 border-[#39AEA9] border-t-transparent animate-spin" />
      </div>
    );
  }

  const dbStatus = health?.components?.database?.status ?? 'Unknown';
  const dbLatency = health?.components?.database?.latency_ms ?? '--';
  const cacheStatus = health?.components?.redis_cache?.status ?? 'Unknown';
  const cacheDriver = health?.components?.redis_cache?.driver ?? '--';
  const tmdbStatus = health?.components?.external_tmdb?.status ?? 'Unknown';
  const tmdbMode = health?.components?.external_tmdb?.mode ?? '--';
  const cpuUtil = health?.system?.cpu_utilization ?? '--';
  const ramUsage = health?.system?.memory_usage ?? '--';

  return (
    <div className="max-w-7xl mx-auto px-6 md:px-10 pt-24 sm:pt-28 pb-16 min-h-screen bg-[#0B131B] space-y-10">
      <div className="space-y-2">
        <h1 className="text-2xl md:text-4xl font-extrabold tracking-tight text-white font-display">Administration</h1>
        <p className="text-sm text-[#8FA8AD]">Monitor system metrics and user activity.</p>
      </div>

      {health && (
        <div className="bg-white/[0.04] rounded-3xl p-6 border border-white/[0.12] space-y-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.12),0_20px_50px_rgba(0,0,0,0.6)]">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
            <h3 className="text-xs uppercase tracking-wider text-[#39AEA9] font-bold">System Telemetry</h3>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                health?.status === 'healthy'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-yellow-500/10 text-yellow-400 border-yellow-500/25'
              }`}
            >
              {health?.status || 'unknown'}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div className="space-y-1 p-3 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <p className="text-[11px] text-[#8FA8AD]">Database</p>
              <p className="text-white font-semibold">{dbStatus}</p>
              <p className="text-[11px] text-[#8FA8AD]">{dbLatency}ms</p>
            </div>
            <div className="space-y-1 p-3 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <p className="text-[11px] text-[#8FA8AD]">Cache</p>
              <p className="text-white font-semibold">{cacheStatus}</p>
              <p className="text-[11px] text-[#8FA8AD]">{cacheDriver}</p>
            </div>
            <div className="space-y-1 p-3 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <p className="text-[11px] text-[#8FA8AD]">TMDB</p>
              <p className="text-white font-semibold">{tmdbStatus}</p>
              <p className="text-[11px] text-[#8FA8AD]">{tmdbMode}</p>
            </div>
            <div className="space-y-1 p-3 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <p className="text-[11px] text-[#8FA8AD]">Resources</p>
              <p className="text-white font-semibold">CPU: {cpuUtil}</p>
              <p className="text-[11px] text-[#8FA8AD]">RAM: {ramUsage}</p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          { icon: Users, label: 'Total Users', value: stats.users },
          { icon: SettingsIcon, label: 'Profiles', value: stats.profiles },
          { icon: Film, label: 'Plays', value: stats.plays },
          { icon: MessageSquare, label: 'Reviews', value: stats.reviews },
          { icon: Heart, label: 'Favorites', value: stats.favorites },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="bg-white/[0.04] rounded-2xl p-5 space-y-2 border border-white/[0.1] shadow-[inset_0_1px_1px_rgba(255,255,255,0.1),0_10px_30px_rgba(0,0,0,0.5)]">
            <div className="text-[#39AEA9]"><Icon className="w-5 h-5" /></div>
            <p className="text-xs font-medium text-[#8FA8AD]">{label}</p>
            <p className="text-2xl font-bold text-white font-display">{value ?? 0}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <h3 className="text-xs uppercase tracking-wider text-[#39AEA9] font-bold">Users</h3>
          <div className="bg-white/[0.04] rounded-3xl overflow-hidden border border-white/[0.12] shadow-[inset_0_1px_1px_rgba(255,255,255,0.12),0_20px_50px_rgba(0,0,0,0.6)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-[#8FA8AD] font-semibold border-b border-white/[0.08]">
                  <tr>
                    <th className="px-5 py-3.5">Email</th>
                    <th className="px-5 py-3.5">Role</th>
                    <th className="px-5 py-3.5">Profiles</th>
                    <th className="px-5 py-3.5">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {usersList.map((usr: any) => (
                    <tr key={usr.id} className="hover:bg-white/[0.03] transition-colors duration-200">
                      <td className="px-5 py-3.5 font-medium text-white">{usr.email}</td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                            usr.is_admin ? 'bg-[#39AEA9]/15 text-[#39AEA9] border-[#39AEA9]/30' : 'bg-white/5 text-[#8FA8AD] border-white/10'
                          }`}
                        >
                          {usr.is_admin ? 'Admin' : 'User'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-[#8FA8AD]">{usr.profile_count} Profile(s)</td>
                      <td className="px-5 py-3.5 text-[#8FA8AD]">{new Date(usr.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2 text-white">
            <Terminal className="w-4 h-4 text-[#39AEA9]" />
            <h3 className="text-xs uppercase tracking-wider text-[#39AEA9] font-bold">System Logs</h3>
          </div>
          <div className="bg-white/[0.04] rounded-3xl p-5 font-mono text-[11px] space-y-2.5 max-h-[360px] overflow-y-auto no-scrollbar border border-white/[0.12] shadow-[inset_0_1px_1px_rgba(255,255,255,0.12),0_20px_50px_rgba(0,0,0,0.6)]">
            {logs.map((log: any, idx: number) => (
              <div key={idx} className="space-y-0.5 leading-relaxed">
                <span className="text-[#8FA8AD]">[{new Date(log.timestamp).toLocaleTimeString()}]</span>{' '}
                <span className={log.level === 'WARNING' ? 'text-yellow-400' : 'text-[#A2D5AB]'}>{log.level}</span>:{' '}
                <span className="text-white/90">{log.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminPageWrapper() {
  return (
    <AdminErrorBoundary>
      <AdminPage />
    </AdminErrorBoundary>
  );
}
