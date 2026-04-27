import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Check, ChevronDown, ChevronUp, Crown, LogOut, Mail, MessageCircle, Plus, Swords, UserCheck, UserMinus, UserX, Users, X } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { Input, Select } from '../../components/ui/Input';
import { OptimizedImage } from '../../components/ui/OptimizedImage';
import { Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import {
  ApiError,
  dashboardsApi,
  referralsApi,
  type PlayerTeam,
  type PlayerTeammateCandidate,
  type PlayerTeamsData,
} from '../../lib/api';
import { formatDate, getStatusConfig } from '../../lib/utils';
import type { TournamentStatus } from '../../types/database';

interface MemberFormState {
  identifier: string;
  inGameName: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function PlayerTeamPage() {
  const { notify } = useNotification();
  const { settings } = useSiteSettings();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PlayerTeamsData | null>(null);
  const [referralCode, setReferralCode] = useState('');

  const [creatingTeam, setCreatingTeam] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamTag, setNewTeamTag] = useState('');
  const [newTeamLogo, setNewTeamLogo] = useState('');

  const [addingMemberTeamId, setAddingMemberTeamId] = useState<string | null>(null);
  const [transferringCaptainTeamId, setTransferringCaptainTeamId] = useState<string | null>(null);
  const [updatingTeamLogoId, setUpdatingTeamLogoId] = useState<string | null>(null);
  const [removingMemberKey, setRemovingMemberKey] = useState<string | null>(null);
  const [respondingInvitationId, setRespondingInvitationId] = useState<string | null>(null);
  const [leavingTeamId, setLeavingTeamId] = useState<string | null>(null);
  const [decidingJoinRequestId, setDecidingJoinRequestId] = useState<string | null>(null);
  const [expandedJoinRequestId, setExpandedJoinRequestId] = useState<string | null>(null);
  const [showJoinRequests, setShowJoinRequests] = useState(false);
  const [memberForms, setMemberForms] = useState<Record<string, MemberFormState>>({});
  const [captainTransferTargets, setCaptainTransferTargets] = useState<Record<string, string>>({});
  const [candidateResults, setCandidateResults] = useState<Record<string, PlayerTeammateCandidate[]>>({});
  const [selectedCandidates, setSelectedCandidates] = useState<Record<string, PlayerTeammateCandidate | null>>({});
  const [searchingTeams, setSearchingTeams] = useState<Record<string, boolean>>({});

  const searchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
  const latestQueryRef = useRef<Record<string, string>>({});

  const loadTeams = async (initialLoad = false) => {
    if (initialLoad) setLoading(true);
    try {
      const response = await dashboardsApi.playerTeams();
      setData(response);
    } finally {
      if (initialLoad) setLoading(false);
    }
  };

  useEffect(() => {
    void loadTeams(true);
    const timers = searchTimersRef.current;

    return () => {
      Object.values(timers).forEach((timer) => {
        if (timer) clearTimeout(timer);
      });
    };
  }, []);

  useEffect(() => {
    const loadReferralCode = async () => {
      try {
        const payload = await referralsApi.overview();
        setReferralCode(payload.referral_code?.code ?? '');
      } catch {
        setReferralCode('');
      }
    };

    void loadReferralCode();
  }, []);

  const teams = data?.teams ?? [];
  const incomingInvitations = data?.incoming_invitations ?? [];
  const outgoingJoinRequests = data?.outgoing_join_requests ?? [];
  const captainTeam = data?.teams?.find((team) => team.is_captain) ?? null;
  const canCreateTeam = Boolean(data?.can_create_team);
  const canRequestCaptaincy = Boolean(data?.can_request_captaincy);
  const pendingCaptaincyRequest = data?.pending_captaincy_request ?? null;
  const websiteName = settings.website_name || 'ArenaDinner';

  const getMemberForm = (teamId: string) => {
    return memberForms[teamId] ?? { identifier: '', inGameName: '' };
  };

  const updateMemberForm = (teamId: string, patch: Partial<MemberFormState>) => {
    setMemberForms((prev) => ({
      ...prev,
      [teamId]: {
        ...getMemberForm(teamId),
        ...patch,
      },
    }));
  };

  const setCaptainTransferTarget = (teamId: string, teammateId: string) => {
    setCaptainTransferTargets((prev) => ({ ...prev, [teamId]: teammateId }));
  };

  const setTeamSearching = (teamId: string, value: boolean) => {
    setSearchingTeams((prev) => ({ ...prev, [teamId]: value }));
  };

  const setTeamCandidates = (teamId: string, results: PlayerTeammateCandidate[]) => {
    setCandidateResults((prev) => ({ ...prev, [teamId]: results }));
  };

  const setSelectedCandidate = (teamId: string, candidate: PlayerTeammateCandidate | null) => {
    setSelectedCandidates((prev) => ({ ...prev, [teamId]: candidate }));
  };

  const searchCandidates = async (teamId: string, query: string) => {
    setTeamSearching(teamId, true);
    try {
      const payload = await dashboardsApi.searchPlayerTeammateCandidates(teamId, query);
      if (latestQueryRef.current[teamId] !== query) return;
      setTeamCandidates(teamId, payload.results);
    } catch {
      if (latestQueryRef.current[teamId] !== query) return;
      setTeamCandidates(teamId, []);
    } finally {
      if (latestQueryRef.current[teamId] === query) {
        setTeamSearching(teamId, false);
      }
    }
  };

  const handleIdentifierChange = (teamId: string, value: string) => {
    updateMemberForm(teamId, { identifier: value });
    setSelectedCandidate(teamId, null);

    const normalized = value.trim();
    latestQueryRef.current[teamId] = normalized;

    const currentTimer = searchTimersRef.current[teamId];
    if (currentTimer) clearTimeout(currentTimer);

    if (normalized.length < 2) {
      setTeamCandidates(teamId, []);
      setTeamSearching(teamId, false);
      return;
    }

    searchTimersRef.current[teamId] = setTimeout(() => {
      void searchCandidates(teamId, normalized);
    }, 250);
  };

  const handleSelectCandidate = (teamId: string, candidate: PlayerTeammateCandidate) => {
    setSelectedCandidate(teamId, candidate);
    setTeamCandidates(teamId, []);

    const form = getMemberForm(teamId);
    updateMemberForm(teamId, {
      identifier: candidate.username,
      inGameName: form.inGameName || candidate.username,
    });
  };

  const buildInviteMessage = (contactHint: string) => {
    const registerUrl = `${window.location.origin}/auth/player/register${referralCode ? `?ref=${encodeURIComponent(referralCode)}` : ''}`;
    return [
      `Join ${websiteName} and my esports team!`,
      `Register here: ${registerUrl}`,
      referralCode ? `Referral code: ${referralCode}` : '',
      contactHint ? `Invite for: ${contactHint}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const getEmailInviteHref = (identifier: string) => {
    const email = identifier.trim();
    if (!EMAIL_REGEX.test(email)) return null;

    const subject = encodeURIComponent(`Join my ${websiteName} Team`);
    const body = encodeURIComponent(buildInviteMessage(email));
    return `mailto:${email}?subject=${subject}&body=${body}`;
  };

  const getWhatsappInviteHref = (identifier: string) => {
    const message = encodeURIComponent(buildInviteMessage(identifier.trim()));
    const digits = identifier.replace(/\D/g, '');
    if (digits.length >= 8) {
      return `https://wa.me/${digits}?text=${message}`;
    }
    return `https://wa.me/?text=${message}`;
  };

  const handleCreateTeam = async () => {
    const name = newTeamName.trim();
    const tag = newTeamTag.trim();

    if (!name) {
      notify('warning', 'Team name required', 'Please enter your team name.');
      return;
    }

    setCreatingTeam(true);
    try {
      const payload = await dashboardsApi.createPlayerTeam({
        name,
        tag: tag || undefined,
        logo_url: newTeamLogo.trim() || undefined,
        request_captaincy: canRequestCaptaincy && !canCreateTeam,
      });
      setNewTeamName('');
      setNewTeamTag('');
      setNewTeamLogo('');
      if (payload.team) {
        notify('success', 'Team created', 'Your team has been created successfully.');
      } else if (payload.captaincy_request) {
        notify('success', 'Captaincy requested', payload.detail ?? 'Your request was submitted for admin approval.');
      } else {
        notify('success', 'Submitted', payload.detail ?? 'Request submitted successfully.');
      }
      await loadTeams();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not create team.';
      notify('warning', 'Team creation failed', message);
    } finally {
      setCreatingTeam(false);
    }
  };

  const handleUpdateTeamLogo = async (team: PlayerTeam, nextLogoUrl: string) => {
    if (!team.is_captain) return;
    setUpdatingTeamLogoId(team.id);
    try {
      const payload = await dashboardsApi.updatePlayerTeam(team.id, {
        logo_url: nextLogoUrl.trim() || null,
      });
      notify('success', 'Team logo updated', payload.detail || 'Team logo saved successfully.');
      await loadTeams();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not update team logo.';
      notify('warning', 'Logo update failed', message);
    } finally {
      setUpdatingTeamLogoId(null);
    }
  };

  const handleTransferCaptain = async (team: PlayerTeam) => {
    const teammateId = captainTransferTargets[team.id] ?? '';
    if (!teammateId) {
      notify('warning', 'Select teammate', 'Please select a teammate to transfer captaincy.');
      return;
    }

    setTransferringCaptainTeamId(team.id);
    try {
      const payload = await dashboardsApi.transferPlayerTeamCaptain(team.id, teammateId);
      notify('success', 'Captaincy transferred', payload.detail || 'Captaincy transferred successfully.');
      setCaptainTransferTarget(team.id, '');
      await loadTeams();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not transfer captaincy.';
      notify('warning', 'Transfer failed', message);
    } finally {
      setTransferringCaptainTeamId(null);
    }
  };

  const handleSendInvite = async (team: PlayerTeam) => {
    if (team.member_count >= team.max_members_allowed) {
      notify('warning', 'Team is full', `A team can have maximum ${team.max_members_allowed} players.`);
      return;
    }

    const form = getMemberForm(team.id);
    const selectedCandidate = selectedCandidates[team.id] ?? null;
    const currentCandidates = candidateResults[team.id] ?? [];

    const inGameName = form.inGameName.trim();
    const manualIdentifier = form.identifier.trim();
    const identifier = selectedCandidate ? selectedCandidate.username : manualIdentifier;

    if (!identifier) {
      notify('warning', 'Player required', 'Select a registered player or enter username/email.');
      return;
    }
    if (!inGameName) {
      notify('warning', 'IGN required', 'Enter teammate in-game name.');
      return;
    }

    if (!selectedCandidate && currentCandidates.length > 0) {
      notify('warning', 'Select player', 'Choose a registered player from the dropdown first.');
      return;
    }

    if (selectedCandidate && !selectedCandidate.eligible) {
      notify('warning', 'Cannot add player', selectedCandidate.reason || 'This player cannot be added right now.');
      return;
    }

    // Optimistic: add a pending invitation row immediately
    const optimisticInviteId = `optimistic-${Date.now()}`;
    const optimisticTimestamp = new Date().toISOString();
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        teams: prev.teams.map((t) =>
          t.id !== team.id ? t : {
            ...t,
            pending_invitations: [
              ...t.pending_invitations,
              {
                id: optimisticInviteId,
                team_id: team.id,
                team_name: team.name,
                team_tag: team.tag,
                team_logo_url: team.logo_url,
                invited_user_id: selectedCandidate?.id ?? optimisticInviteId,
                invited_user_username: identifier,
                invited_user_email: selectedCandidate?.email ?? '',
                invited_user_avatar_url: selectedCandidate?.avatar_url ?? null,
                invited_by_id: team.captain.id,
                invited_by_username: team.captain.username,
                in_game_name: inGameName,
                message: null,
                status: 'pending',
                responded_at: null,
                created_at: optimisticTimestamp,
                updated_at: optimisticTimestamp,
                optimistic: true,
              },
            ],
          }
        ),
      };
    });

    setAddingMemberTeamId(team.id);
    updateMemberForm(team.id, { identifier: '', inGameName: '' });
    setSelectedCandidate(team.id, null);
    setTeamCandidates(team.id, []);
    try {
      const payload = await dashboardsApi.sendPlayerTeamInvite(team.id, {
        identifier,
        in_game_name: inGameName,
      });
      notify('success', 'Invitation sent', payload.detail || 'Player can join after accepting your request.');
      await loadTeams();
    } catch (error) {
      // Roll back optimistic invite row
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          teams: prev.teams.map((t) =>
            t.id !== team.id ? t : {
              ...t,
              pending_invitations: t.pending_invitations.filter((inv) => inv.id !== optimisticInviteId),
            }
          ),
        };
      });
      const message = error instanceof ApiError ? error.detail : 'Could not send invitation.';
      notify('warning', 'Invitation failed', message);
    } finally {
      setAddingMemberTeamId(null);
    }
  };

  const handleRemoveMember = async (team: PlayerTeam, memberId: string, username: string) => {
    if (!team.is_captain) return;
    setRemovingMemberKey(`${team.id}:${memberId}`);
    try {
      const payload = await dashboardsApi.removePlayerTeamMember(team.id, memberId);
      notify('success', 'Teammate removed', payload.detail || `${username} removed from roster.`);
      await loadTeams();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not remove teammate.';
      notify('warning', 'Remove failed', message);
    } finally {
      setRemovingMemberKey(null);
    }
  };

  const handleRespondInvitation = async (invitationId: string, action: 'accept' | 'decline') => {
    // Optimistic: remove invitation from list immediately
    const snapshot = data;
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        incoming_invitations: prev.incoming_invitations.filter((inv) => inv.id !== invitationId),
      };
    });

    setRespondingInvitationId(invitationId);
    try {
      const payload = await dashboardsApi.respondToPlayerTeamInvitation(invitationId, action);
      notify('success', action === 'accept' ? 'Invitation accepted' : 'Invitation declined', payload.detail);
      await loadTeams();
    } catch (error) {
      // Roll back
      setData(snapshot);
      const message = error instanceof ApiError ? error.detail : 'Could not update invitation.';
      notify('warning', 'Action failed', message);
    } finally {
      setRespondingInvitationId(null);
    }
  };

  const handleLeaveTeam = async (teamId: string) => {
    setLeavingTeamId(teamId);
    try {
      const payload = await dashboardsApi.leavePlayerTeam(teamId);
      notify('success', 'Team left', payload.detail || 'You left the team successfully.');
      await loadTeams();
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not leave team.';
      notify('warning', 'Leave team failed', message);
    } finally {
      setLeavingTeamId(null);
    }
  };

  const handleDecideJoinRequest = async (
    teamId: string,
    joinRequestId: string,
    action: 'accept' | 'reject'
  ) => {
    // Optimistic: remove request from list; on accept also add member to roster with pending pill
    const snapshot = data;
    if (action === 'accept') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          teams: prev.teams.map((t) => {
            if (t.id !== teamId) return t;
            const req = t.incoming_join_requests.find((r) => r.id === joinRequestId);
            return {
              ...t,
              incoming_join_requests: t.incoming_join_requests.filter((r) => r.id !== joinRequestId),
              member_count: t.member_count + 1,
              members: [
                ...t.members,
                {
                  id: `optimistic-${joinRequestId}`,
                  username: req?.player_username ?? '...',
                  avatar_url: req?.player_avatar_url ?? null,
                  in_game_name: req?.in_game_name ?? '',
                  is_captain: false,
                  optimistic: true,
                },
              ],
            };
          }),
        };
      });
    } else {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          teams: prev.teams.map((t) =>
            t.id !== teamId ? t : {
              ...t,
              incoming_join_requests: t.incoming_join_requests.filter((r) => r.id !== joinRequestId),
            }
          ),
        };
      });
    }

    setDecidingJoinRequestId(joinRequestId);
    try {
      const payload = await dashboardsApi.decideTeamJoinRequest(teamId, joinRequestId, { action });
      notify(
        'success',
        action === 'accept' ? 'Player accepted' : 'Request rejected',
        payload.detail
      );
      await loadTeams();
    } catch (error) {
      // Roll back
      setData(snapshot);
      const message = error instanceof ApiError ? error.detail : 'Could not update join request.';
      notify('warning', 'Join request update failed', message);
    } finally {
      setDecidingJoinRequestId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">My Team</h1>
            <p className="text-slate-400 text-sm mt-1">Create your team and manage invite-based roster requests</p>
          </div>
          <Link to="/tournaments">
            <Button icon={<Swords size={16} />} size="sm">Find Tournament</Button>
          </Link>
        </div>

        {!loading && incomingInvitations.length > 0 && (
          <Card>
            <CardHeader>
              <h2 className="font-display text-lg font-bold text-white">Pending Team Invitations</h2>
            </CardHeader>
            <CardBody className="space-y-3">
              {incomingInvitations.map((invitation) => (
                <div
                  key={invitation.id}
                  className="rounded-xl border border-arena-border bg-arena-surface px-3 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {invitation.team_name} {invitation.team_tag ? `(${invitation.team_tag})` : ''}
                    </p>
                    <p className="text-2xs text-slate-400">
                      Invited by {invitation.invited_by_username} • IGN: {invitation.in_game_name}
                    </p>
                    <p className="text-2xs text-slate-500 mt-1">
                      {new Date(invitation.created_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<X size={14} />}
                      loading={respondingInvitationId === invitation.id}
                      disabled={respondingInvitationId !== null && respondingInvitationId !== invitation.id}
                      onClick={() => {
                        void handleRespondInvitation(invitation.id, 'decline');
                      }}
                    >
                      Decline
                    </Button>
                    <Button
                      size="sm"
                      icon={<Check size={14} />}
                      loading={respondingInvitationId === invitation.id}
                      disabled={respondingInvitationId !== null && respondingInvitationId !== invitation.id}
                      onClick={() => {
                        void handleRespondInvitation(invitation.id, 'accept');
                      }}
                    >
                      Accept
                    </Button>
                  </div>
                </div>
              ))}
            </CardBody>
          </Card>
        )}

        {!loading && outgoingJoinRequests.length > 0 && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-white">My Team Join Requests</h2>
                <button
                  type="button"
                  onClick={() => setShowJoinRequests((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-300 hover:text-white transition-colors"
                >
                  {showJoinRequests ? 'Hide' : 'Show'} ({outgoingJoinRequests.length})
                  {showJoinRequests ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>
            </CardHeader>
            {showJoinRequests && (
              <CardBody className="space-y-2">
                {outgoingJoinRequests.map((requestItem) => (
                  <div
                    key={requestItem.id}
                    className="rounded-xl border border-arena-border bg-arena-surface px-3 py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {requestItem.team_name} {requestItem.team_tag ? `(${requestItem.team_tag})` : ''}
                      </p>
                      <p className="text-2xs text-slate-500">
                        Requested at {new Date(requestItem.created_at).toLocaleString()}
                      </p>
                      {requestItem.review_note && (
                        <p className="text-2xs text-slate-400 mt-1">Note: {requestItem.review_note}</p>
                      )}
                    </div>
                    <Badge
                      variant={
                        requestItem.status === 'accepted'
                          ? 'success'
                          : requestItem.status === 'pending'
                            ? 'warning'
                            : 'neutral'
                      }
                      size="sm"
                    >
                      {requestItem.status}
                    </Badge>
                  </div>
                ))}
              </CardBody>
            )}
          </Card>
        )}

        {!captainTeam && !loading && (canCreateTeam || canRequestCaptaincy || Boolean(pendingCaptaincyRequest)) && (
          <Card>
            <CardHeader>
              <h2 className="font-display text-lg font-bold text-white">
                {canCreateTeam ? 'Create Team' : 'Request Captaincy'}
              </h2>
            </CardHeader>
            <CardBody className="space-y-4">
              <Input
                label="Team Name"
                placeholder="Enter team name"
                value={newTeamName}
                onChange={(event) => setNewTeamName(event.target.value)}
              />
              <Input
                label="Team Tag (optional)"
                placeholder="e.g. S8UL"
                value={newTeamTag}
                onChange={(event) => setNewTeamTag(event.target.value.toUpperCase())}
              />
              {canCreateTeam && (
                <ImageUploadField
                  label="Team Logo (optional)"
                  value={newTeamLogo}
                  onChange={setNewTeamLogo}
                  folder="teams/logos"
                  hint="Optional. You can upload or change the team logo later."
                  previewClassName="w-24 h-24 object-cover rounded-xl border border-arena-border bg-arena-surface"
                />
              )}
              <div className="flex justify-end">
                <Button
                  icon={<Plus size={16} />}
                  onClick={handleCreateTeam}
                  loading={creatingTeam}
                >
                  {canCreateTeam ? 'Create Team' : pendingCaptaincyRequest ? 'Update Request' : 'Request Captaincy'}
                </Button>
              </div>
              {!canCreateTeam && (
                <p className="text-xs text-slate-500">
                  Admin approval is required before team creation.
                </p>
              )}
              {pendingCaptaincyRequest && (
                <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-3 py-2">
                  <p className="text-xs text-cyan-300 font-semibold">Captaincy request pending</p>
                  <p className="text-2xs text-slate-400 mt-1">
                    Requested on {new Date(pendingCaptaincyRequest.created_at).toLocaleString()} for team{' '}
                    <span className="text-white font-semibold">{pendingCaptaincyRequest.requested_team_name}</span>.
                  </p>
                </div>
              )}
            </CardBody>
          </Card>
        )}

        {loading ? (
          <Card>
            <CardBody className="space-y-4" aria-busy="true">
              <div className="flex items-center gap-3">
                <Skeleton height={52} width={52} />
                <div className="space-y-2 flex-1">
                  <Skeleton height={20} width={180} />
                  <Skeleton height={12} width={120} />
                </div>
                <Skeleton height={24} width={82} rounded="full" />
              </div>
              <SkeletonText lines={3} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} height={58} className="w-full" />
                ))}
              </div>
            </CardBody>
          </Card>
        ) : teams.length === 0 ? (
          <Card>
            <CardBody className="space-y-3">
              <p className="text-sm text-slate-400">You are not part of any team yet.</p>
              <p className="text-xs text-slate-500">Create a team to start sending join invitations to registered players.</p>
            </CardBody>
          </Card>
        ) : (
          teams.map((team) => {
            const tournamentStatus = team.tournament
              ? getStatusConfig(team.tournament.status as TournamentStatus)
              : null;
            const memberForm = getMemberForm(team.id);
            const candidates = candidateResults[team.id] ?? [];
            const selectedCandidate = selectedCandidates[team.id] ?? null;
            const searching = Boolean(searchingTeams[team.id]);
            const isTeamFull = team.member_count >= team.max_members_allowed;
            const transferOptions = team.members
              .filter((member) => !member.is_captain)
              .map((member) => ({
                value: member.id,
                label: `${member.username} (${member.in_game_name})`,
              }));
            const transferTarget = captainTransferTargets[team.id] ?? '';
            const showInviteActions =
              team.is_captain
              && !isTeamFull
              && !selectedCandidate
              && memberForm.identifier.trim().length >= 2
              && !searching
              && candidates.length === 0;

            const emailInviteHref = getEmailInviteHref(memberForm.identifier);
            const whatsappInviteHref = getWhatsappInviteHref(memberForm.identifier);

            return (
              <Card key={team.id}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl border border-arena-border overflow-hidden bg-arena-surface flex-shrink-0">
                        {team.logo_url ? (
                          <OptimizedImage
                            src={team.logo_url}
                            alt={`${team.name} logo`}
                            width={48}
                            height={48}
                            pictureClassName="block w-full h-full"
                            className="w-full h-full object-cover"
                            loading="lazy"
                            fit="cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-sm font-bold text-slate-400">
                            {team.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-display text-xl font-bold text-white truncate">{team.name}</h2>
                        <div className="flex items-center gap-2 mt-1">
                          {team.tag && <Badge variant="neutral" size="sm">{team.tag}</Badge>}
                          {team.is_captain ? (
                            <Badge variant="gold" size="sm">You are Captain</Badge>
                          ) : (
                            <Badge variant="cyan" size="sm">Member</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right text-sm">
                      <p className="text-slate-500">Members</p>
                      <p className="text-white font-semibold">
                        {team.member_count}/{team.max_members_allowed}
                      </p>
                    </div>
                  </div>
                </CardHeader>

                <CardBody className="space-y-4">
                  {team.is_captain && (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">Team Logo</h3>
                        <p className="text-2xs text-slate-500 mt-0.5">
                          Optional. Upload now or update later anytime.
                        </p>
                      </div>
                      <ImageUploadField
                        label="Team Logo"
                        value={team.logo_url ?? ''}
                        onChange={(nextUrl) => {
                          void handleUpdateTeamLogo(team, nextUrl);
                        }}
                        folder="teams/logos"
                        disabled={updatingTeamLogoId === team.id}
                        previewClassName="w-24 h-24 object-cover rounded-xl border border-arena-border bg-arena-surface"
                      />
                    </div>
                  )}

                  {team.tournament ? (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs text-slate-500 uppercase tracking-wider">Assigned Tournament</p>
                          <p className="text-sm font-semibold text-white mt-0.5">{team.tournament.title}</p>
                        </div>
                        {tournamentStatus && (
                          <Badge variant={tournamentStatus.variant} dot={tournamentStatus.dot} size="sm">
                            {tournamentStatus.label}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-2 text-xs text-slate-400 flex items-center gap-1.5">
                        <Calendar size={13} className="text-slate-500" />
                        {formatDate(team.tournament.start_date)}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-3 text-sm text-slate-500">
                      Team is not linked to a tournament yet.
                    </div>
                  )}

                  {team.is_captain && (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">Invite Teammate</h3>
                        <p className="text-2xs text-slate-500 mt-0.5">
                          Captain can only send join requests. Player is added only after accepting invite.
                        </p>
                      </div>
                      {isTeamFull && (
                        <p className="text-xs text-warning-400">
                          Team roster is full. Remove a member to add a new player.
                        </p>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                        <div className="relative">
                          <Input
                            label="Search Player (username/email)"
                            placeholder="Type at least 2 characters"
                            value={memberForm.identifier}
                            onChange={(event) => handleIdentifierChange(team.id, event.target.value)}
                          />

                          {searching && (
                            <p className="text-2xs text-slate-500 mt-1">Searching registered players...</p>
                          )}

                          {!searching && selectedCandidate && (
                            <div className="mt-1 flex items-center gap-2 text-2xs">
                              <Badge variant={selectedCandidate.eligible ? 'success' : 'warning'} size="sm">
                                {selectedCandidate.eligible ? 'Selected' : 'Not Eligible'}
                              </Badge>
                              <span className="text-slate-400 truncate">{selectedCandidate.username} ({selectedCandidate.email})</span>
                            </div>
                          )}

                          {!searching && !selectedCandidate && candidates.length > 0 && (
                            <div className="absolute z-20 mt-1 w-full bg-arena-card border border-arena-border rounded-xl shadow-modal max-h-52 overflow-y-auto">
                              {candidates.map((candidate) => (
                                <button
                                  key={candidate.id}
                                  type="button"
                                  onClick={() => handleSelectCandidate(team.id, candidate)}
                                  className="w-full text-left px-3 py-2.5 hover:bg-arena-hover border-b last:border-0 border-arena-border/60"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-sm text-white font-semibold truncate">{candidate.username}</p>
                                      <p className="text-2xs text-slate-500 truncate">{candidate.email}</p>
                                    </div>
                                    <Badge variant={candidate.eligible ? 'success' : 'warning'} size="sm">
                                      {candidate.eligible ? 'Available' : 'Unavailable'}
                                    </Badge>
                                  </div>
                                  {!candidate.eligible && candidate.reason && (
                                    <p className="text-2xs text-warning-400 mt-1">{candidate.reason}</p>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <Input
                          label="In-game Name"
                          placeholder="teammate IGN"
                          value={memberForm.inGameName}
                          onChange={(event) => updateMemberForm(team.id, { inGameName: event.target.value })}
                        />

                        <Button
                          icon={<Plus size={16} />}
                          fullWidth
                          disabled={isTeamFull}
                          onClick={() => {
                            void handleSendInvite(team);
                          }}
                          loading={addingMemberTeamId === team.id}
                        >
                          Send Invite
                        </Button>
                      </div>

                      {showInviteActions && (
                        <div className="rounded-lg border border-gold-500/20 bg-gold-500/5 p-3 space-y-2">
                          <p className="text-xs text-slate-300">
                            No registered player found for <span className="font-semibold text-white">{memberForm.identifier.trim()}</span>.
                            Send invite to join {websiteName} with your referral code.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <a
                              href={emailInviteHref ?? '#'}
                              onClick={(event) => {
                                if (!emailInviteHref) {
                                  event.preventDefault();
                                }
                              }}
                              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border ${emailInviteHref
                                ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                                : 'border-arena-border bg-arena-hover text-slate-500 cursor-not-allowed'}`}
                            >
                              <Mail size={14} />
                              Send Email Invite
                            </a>
                            <a
                              href={whatsappInviteHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border border-success-500/30 bg-success-500/10 text-success-300 hover:bg-success-500/20"
                            >
                              <MessageCircle size={14} />
                              Send WhatsApp Invite
                            </a>
                          </div>
                          {referralCode ? (
                            <p className="text-2xs text-slate-500">Referral code included: <span className="text-gold-400 font-semibold">{referralCode}</span></p>
                          ) : (
                            <p className="text-2xs text-slate-500">Invite link will still work without referral code.</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {team.is_captain && team.pending_invitations.length > 0 && (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">Pending Join Requests</h3>
                        <p className="text-2xs text-slate-500 mt-0.5">
                          Players appear in roster only after they accept invitation.
                        </p>
                      </div>
                      <div className="space-y-2">
                        {team.pending_invitations.map((invitation) => {
                          const isOptimistic = 'optimistic' in invitation && invitation.optimistic;
                          return (
                            <div
                              key={invitation.id}
                              className={`rounded-lg border bg-arena-card px-3 py-2 flex items-center justify-between gap-2 transition-opacity ${isOptimistic ? 'border-cyan-500/30 opacity-70' : 'border-arena-border/70'}`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm text-white font-semibold truncate">
                                  {invitation.invited_user_username}
                                </p>
                                <p className="text-2xs text-slate-500 truncate">
                                  {invitation.invited_user_email} • IGN: {invitation.in_game_name}
                                </p>
                              </div>
                              {isOptimistic
                                ? <Badge variant="cyan" size="sm">Sending…</Badge>
                                : <Badge variant="warning" size="sm">Pending</Badge>
                              }
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {team.is_captain && team.incoming_join_requests.length > 0 && (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">Incoming Player Join Requests</h3>
                        <p className="text-2xs text-slate-500 mt-0.5">
                          Review player profile details and approve/reject membership request.
                        </p>
                      </div>
                      <div className="space-y-2">
                        {team.incoming_join_requests.map((joinRequest) => {
                          const isExpanded = expandedJoinRequestId === joinRequest.id;
                          return (
                            <div key={joinRequest.id} className="rounded-lg border border-arena-border/70 bg-arena-card px-3 py-3 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-white truncate">{joinRequest.player_username}</p>
                                  <p className="text-2xs text-slate-500 truncate">
                                    {joinRequest.player_email} • IGN: {joinRequest.in_game_name || 'N/A'}
                                  </p>
                                  {joinRequest.message && (
                                    <p className="text-2xs text-slate-400 mt-1">{joinRequest.message}</p>
                                  )}
                                </div>
                                <Badge variant="warning" size="sm">Pending</Badge>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() => {
                                    setExpandedJoinRequestId(isExpanded ? null : joinRequest.id);
                                  }}
                                >
                                  {isExpanded ? 'Hide Profile' : 'Open Profile'}
                                </Button>
                                <Button
                                  variant="danger"
                                  size="xs"
                                  icon={<UserX size={12} />}
                                  loading={decidingJoinRequestId === joinRequest.id}
                                  disabled={Boolean(decidingJoinRequestId && decidingJoinRequestId !== joinRequest.id)}
                                  onClick={() => {
                                    void handleDecideJoinRequest(team.id, joinRequest.id, 'reject');
                                  }}
                                >
                                  Reject
                                </Button>
                                <Button
                                  size="xs"
                                  icon={<UserCheck size={12} />}
                                  loading={decidingJoinRequestId === joinRequest.id}
                                  disabled={Boolean(decidingJoinRequestId && decidingJoinRequestId !== joinRequest.id)}
                                  onClick={() => {
                                    void handleDecideJoinRequest(team.id, joinRequest.id, 'accept');
                                  }}
                                >
                                  Accept
                                </Button>
                              </div>
                              {isExpanded && (
                                <div className="rounded-md border border-arena-border bg-arena-surface/60 p-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-2xs">
                                  <p className="text-slate-400">Display Name: <span className="text-white">{joinRequest.player_display_name || 'N/A'}</span></p>
                                  <p className="text-slate-400">Username: <span className="text-white">{joinRequest.player_username}</span></p>
                                  <p className="text-slate-400">BGMI UID: <span className="text-white">{joinRequest.player_bgmi_uid || 'N/A'}</span></p>
                                  <p className="text-slate-400">Free Fire UID: <span className="text-white">{joinRequest.player_ff_uid || 'N/A'}</span></p>
                                  <p className="text-slate-400">Joined Platform: <span className="text-white">{new Date(joinRequest.player_created_at).toLocaleString()}</span></p>
                                  <p className="text-slate-400">Requested At: <span className="text-white">{new Date(joinRequest.created_at).toLocaleString()}</span></p>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {team.is_captain && transferOptions.length > 0 && (
                    <div className="rounded-xl border border-arena-border bg-arena-surface p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white">Transfer Captaincy</h3>
                        <p className="text-2xs text-slate-500 mt-0.5">
                          Transfer team leadership to one of your current teammates.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                        <Select
                          label="Teammate"
                          value={transferTarget}
                          onChange={(event) => setCaptainTransferTarget(team.id, event.target.value)}
                          options={[
                            { value: '', label: 'Select teammate' },
                            ...transferOptions,
                          ]}
                        />
                        <div className="md:col-span-2">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              void handleTransferCaptain(team);
                            }}
                            loading={transferringCaptainTeamId === team.id}
                          >
                            Transfer Captaincy
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Users size={16} className="text-cyan-400" />
                      Team Roster
                    </h3>
                    <p className="text-2xs text-slate-500">
                      {team.member_count < team.min_members_required
                        ? `Need ${team.min_members_required - team.member_count} more player(s) to reach minimum roster.`
                        : 'Minimum roster requirement met.'}
                    </p>
                    {team.members.map((member) => {
                      const isOptimistic = 'optimistic' in member && member.optimistic;
                      return (
                        <div
                          key={member.id}
                          className={`flex items-center gap-3 rounded-lg border bg-arena-surface px-3 py-2 transition-opacity ${isOptimistic ? 'border-cyan-500/30 opacity-70' : 'border-arena-border'}`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 flex items-center justify-center text-xs font-bold text-slate-300">
                            {member.username[0]?.toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{member.username}</p>
                            <p className="text-2xs text-slate-500 truncate">IGN: {member.in_game_name}</p>
                          </div>
                          {isOptimistic && (
                            <span className="text-2xs px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 shrink-0">
                              Joining…
                            </span>
                          )}
                          {member.is_captain && !isOptimistic && (
                            <span className="inline-flex items-center gap-1 text-xs text-gold-400 font-semibold">
                              <Crown size={12} />
                              Captain
                            </span>
                          )}
                          {team.is_captain && !member.is_captain && !isOptimistic && (
                            <Button
                              variant="danger"
                              size="xs"
                              icon={<UserMinus size={12} />}
                              loading={removingMemberKey === `${team.id}:${member.id}`}
                              onClick={() => {
                                void handleRemoveMember(team, member.id, member.username);
                              }}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!team.is_captain && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<LogOut size={14} />}
                        loading={leavingTeamId === team.id}
                        onClick={() => {
                          void handleLeaveTeam(team.id);
                        }}
                      >
                        Leave Team
                      </Button>
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })
        )}
      </div>
    </PageShell>
  );
}
