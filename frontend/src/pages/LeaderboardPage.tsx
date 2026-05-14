import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, ExternalLink } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Badge } from '../components/ui/Badge';
import { Skeleton, SkeletonTableRows } from '../components/ui/Skeleton';
import { tournamentsApi, type LeaderboardEntryApi } from '../lib/api';
import { formatCurrency, getGameConfig } from '../lib/utils';
import type { Tournament } from '../types/database';

function getTeamCode(teamName: string) {
  const words = teamName.replace(/[^a-zA-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const code = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : teamName.slice(0, 2);
  return code.toUpperCase();
}

function getBadgeTone(index: number) {
  if (index === 0) return '';
  if (index === 1) return ' silver';
  if (index === 2) return ' bronze';
  return ' dark';
}

export function LeaderboardPage() {
  const [ongoingTournaments, setOngoingTournaments] = useState<Tournament[]>([]);
  const [leaderboards, setLeaderboards] = useState<Record<string, LeaderboardEntryApi[]>>({});
  const [tournamentTeamLogos, setTournamentTeamLogos] = useState<Record<string, Record<string, string>>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const tournaments = await tournamentsApi.ongoing();
        if (!active) return;
        setOngoingTournaments(tournaments);

        const leaderboardEntries = await Promise.all(
          tournaments.map(async (tournament) => [tournament.id, await tournamentsApi.leaderboard(tournament.id)] as const)
        );
        const tournamentTeams = await Promise.all(
          tournaments.map(async (tournament) => [tournament.id, await tournamentsApi.teams(tournament.id)] as const)
        );

        if (!active) return;
        setLeaderboards(Object.fromEntries(leaderboardEntries));
        setTournamentTeamLogos(
          Object.fromEntries(
            tournamentTeams.map(([tournamentId, teams]) => [
              tournamentId,
              Object.fromEntries(
                teams
                  .filter((team) => Boolean(team.logo_url))
                  .map((team) => [team.id, team.logo_url as string])
              ),
            ])
          )
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <PageShell variant="public">
      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="section-heading mb-1">Leaderboards</h1>
          <p className="text-slate-400 text-sm">Live standings for ongoing tournaments</p>
        </div>

        {loading ? (
          <div className="space-y-6">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="arena-card overflow-hidden">
                <div className="h-32 skeleton-shimmer" />
                <div className="px-6 py-4 flex gap-4">
                  <Skeleton height={16} width={80} />
                  <Skeleton height={16} width={60} />
                </div>
                <div className="arena-table-wrap"><table className="w-full">
                  <tbody><SkeletonTableRows rows={6} cols={4} /></tbody>
                </table></div>
              </div>
            ))}
          </div>
        ) : (
          ongoingTournaments.map((t) => {
            const gameConfig = getGameConfig(t.game);
            const entries = leaderboards[t.id] ?? [];
            const logoByTeamId = tournamentTeamLogos[t.id] ?? {};

            return (
              <div key={t.id} className="arena-card overflow-hidden mb-6">
                <div className="relative h-32 overflow-hidden">
                  <img
                    src={t.banner_url ?? ''}
                    alt={t.title}
                    width={1200}
                    height={320}
                    className="w-full h-full object-cover opacity-30"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="absolute inset-0 flex items-center justify-between px-6">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant={gameConfig.variant}>{gameConfig.label}</Badge>
                        <span className="live-indicator">LIVE</span>
                      </div>
                      <h2 className="font-display text-2xl font-bold text-white">{t.title}</h2>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-2xs text-slate-500 uppercase tracking-wider">Prize Pool</p>
                        <p className="font-display text-2xl font-bold text-gold-400">{formatCurrency(t.prize_pool)}</p>
                      </div>
                      <Link
                        to={`/live/${t.id}`}
                        className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-arena-bg font-bold rounded-xl text-sm transition-colors shadow-glow-cyan"
                      >
                        <ExternalLink size={14} />
                        Full View
                      </Link>
                    </div>
                  </div>
                </div>

                {entries.length === 0 ? (
                  <div className="p-6 text-center text-slate-500 text-sm">No standings available yet.</div>
                ) : (
                  <div className="arena-table-wrap"><table className="w-full">
                    <thead>
                      <tr className="border-b border-arena-border bg-arena-surface/50">
                        <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-6 py-3 w-12">#</th>
                        <th className="text-left text-2xs text-slate-500 uppercase tracking-wider px-4 py-3">Team</th>
                        <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-4 py-3">Kills</th>
                        <th className="text-right text-2xs text-slate-500 uppercase tracking-wider px-6 py-3">Total Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((row, i) => (
                        <tr key={row.team_id} className={`border-b border-arena-border/50 last:border-0 ${i === 0 ? 'bg-gold-500/5' : ''}`}>
                          <td className="px-6 py-3">
                            <span className={`font-bold text-sm ${i === 0 ? 'rank-gold text-base' : i === 1 ? 'rank-silver' : i === 2 ? 'rank-bronze' : 'text-slate-500'}`}>
                              {row.rank}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="arena-team-cell">
                              {logoByTeamId[row.team_id] ? (
                                <img
                                  src={logoByTeamId[row.team_id]}
                                  alt={`${row.team_name} logo`}
                                  className="w-9 h-9 rounded-lg border border-arena-border/70 object-cover bg-arena-surface flex-shrink-0"
                                  loading="lazy"
                                />
                              ) : (
                                <span className={`arena-team-badge${getBadgeTone(i)}`}>{getTeamCode(row.team_name)}</span>
                              )}
                              <span>
                                <span className="arena-team-main">{row.team_name}</span>
                                <span className="arena-team-sub">{gameConfig.label} · Live</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-sm font-bold text-danger-400">{row.kills}</td>
                          <td className="px-6 py-3 text-right">
                            <span className={`font-display font-bold ${i === 0 ? 'text-gold-400 text-lg' : 'text-white'}`}>
                              {row.total_points}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </div>
            );
          })
        )}

        {!loading && ongoingTournaments.length === 0 && (
          <div className="text-center py-20 arena-card">
            <Trophy size={40} className="text-slate-600 mx-auto mb-4" />
            <h3 className="font-display text-xl font-bold text-slate-500 mb-2">No live tournaments</h3>
            <p className="text-slate-600 text-sm">Check back when matches are in progress</p>
          </div>
        )}
      </div>
    </PageShell>
  );
}
