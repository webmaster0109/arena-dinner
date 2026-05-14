/**
 * Centralised React Query key factory.
 * Every query key lives here so invalidations are always consistent.
 */

export const queryKeys = {
  // Public
  tournaments: (filters?: Record<string, string>) =>
    filters && Object.keys(filters).length ? ['tournaments', filters] : ['tournaments'],
  tournamentCalendar: (filters?: Record<string, string>) =>
    filters && Object.keys(filters).length ? ['tournament-calendar', filters] : ['tournament-calendar'],
  tournament: (id: string) => ['tournament', id] as const,
  leaderboard: (id: string) => ['leaderboard', id] as const,
  killFeed: (id: string) => ['kill-feed', id] as const,
  news: (q?: string, category?: string, contentType?: string, tag?: string) =>
    ['news', q ?? '', category ?? 'all', contentType ?? 'all', tag ?? ''] as const,
  newsTaxonomy: () => ['news-taxonomy'] as const,
  newsDetail: (slug: string) => ['news-detail', slug] as const,

  // Authenticated — player
  playerDashboard: () => ['player-dashboard'] as const,
  playerTournaments: () => ['player-tournaments'] as const,
  playerTeams: () => ['player-teams'] as const,
  teamSearch: (q?: string) => ['team-search', q ?? ''] as const,
  wallet: () => ['wallet'] as const,
  notifications: () => ['notifications'] as const,

  // Authenticated — organizer
  organizerDashboard: () => ['organizer-dashboard'] as const,
  organizerTournaments: () => ['organizer-tournaments'] as const,

  // Authenticated — admin
  adminDashboard: () => ['admin-dashboard'] as const,
  adminFinance: (filters?: Record<string, string>) =>
    filters ? ['admin-finance', filters] : ['admin-finance'],
  adminUsers: (filters?: Record<string, string>) =>
    filters ? ['admin-users', filters] : ['admin-users'],
} as const;
