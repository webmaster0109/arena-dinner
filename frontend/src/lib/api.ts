import type {
  Notification as AppNotification,
  Profile,
  PublicTournamentCalendarItem,
  Referral,
  ReferralCode,
  SeasonPassTier,
  Team,
  TransactionType,
  Tournament,
  GameType,
  TeamSize,
} from '../types/database';

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

const configuredApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
const API_BASE_URL = (configuredApiBase || (import.meta.env.DEV ? '/api' : '')).replace(/\/$/, '');

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

const LEGACY_ACCESS_TOKEN_KEY = 'arena_access_token';
const LEGACY_REFRESH_TOKEN_KEY = 'arena_refresh_token';
const DEVICE_ID_KEY = 'arena_device_id';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

function extractErrorMessage(errorData: unknown): string {
  if (!errorData) return 'Request failed';
  if (typeof errorData === 'string') return errorData;
  if (typeof errorData !== 'object') return 'Request failed';

  const record = errorData as Record<string, unknown>;
  const detail = record.detail;
  if (typeof detail === 'string') return detail;

  const nonField = record.non_field_errors;
  if (Array.isArray(nonField) && typeof nonField[0] === 'string') {
    return nonField[0];
  }

  const firstValue = Object.values(record)[0];
  if (Array.isArray(firstValue) && typeof firstValue[0] === 'string') {
    return firstValue[0];
  }

  return 'Request failed';
}

interface AuthUser {
  id: string;
  email: string;
}

export interface AuthPayload {
  user: AuthUser;
  profile: Profile;
}

type LoginResponse = AuthPayload;

interface OtpRequestResponse {
  message: string;
  expires_in_minutes: number;
}

export interface OtpVerifyPayload {
  email: string;
  otp: string;
}

export interface PasswordResetRequestPayload {
  email: string;
}

export interface PasswordResetConfirmPayload {
  token: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  username: string;
  role: 'player' | 'organizer';
  full_name?: string;
  dob?: string;
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  bgmi_uid?: string;
  ff_uid?: string;
  referral_code?: string;
}

export interface GoogleAuthPayload {
  credential: string;
  role?: 'player' | 'organizer';
  username?: string;
  referral_code?: string;
}

export interface GoogleConnectPayload {
  credential: string;
}

export interface FacebookAuthPayload {
  access_token: string;
  role?: 'player' | 'organizer';
  referral_code?: string;
}

export interface FacebookConnectPayload {
  access_token: string;
}

export interface DiscordAuthPayload {
  code: string;
  redirect_uri?: string;
  role?: 'player' | 'organizer';
  referral_code?: string;
}

export interface DiscordConnectPayload {
  code: string;
  redirect_uri?: string;
}

export interface ProfileUpdatePayload {
  username?: string;
  display_name?: string | null;
  full_name?: string | null;
  dob?: string | null;
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say' | null;
  phone_number?: string | null;
  avatar_url?: string | null;
  bgmi_uid?: string | null;
  ff_uid?: string | null;
}

export interface LeaderboardEntryApi {
  team_id: string;
  team_name: string;
  kills: number;
  placement: number | null;
  placement_points: number;
  kill_points: number;
  total_points: number;
  rank: number;
  change: 'up' | 'down' | 'same';
}

export interface KillFeedEventApi {
  id: string;
  tournament_id: string;
  attacker_team_id: string | null;
  attacker_team_name: string | null;
  victim_team_name: string;
  kills: number;
  message: string;
  created_by_id: string | null;
  created_at: string;
}

export interface LiveControlEntryApi {
  team_id: string;
  team_name: string;
  placement: number | null;
  kills: number;
  placement_points: number;
  kill_points: number;
  total_points: number;
}

export interface TournamentMatchPlanRowApi {
  match_id: string;
  match_number: number;
  round: number;
  map: string;
  status: 'scheduled' | 'lobby' | 'in_progress' | 'completed';
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
}

export interface TournamentMatchPlanApi {
  required_match_count: number;
  map_rotation: string[];
  results: TournamentMatchPlanRowApi[];
}

export interface TournamentActiveMatchApi {
  flow_state: 'next_match_pending' | 'match_live' | 'match_completed' | 'paused' | 'tournament_completed';
  status_message: string;
  active_match_number: number;
  active_match_map: string;
  active_match_status: 'scheduled' | 'lobby' | 'in_progress' | 'completed';
  next_match_number: number | null;
  next_match_map: string | null;
  completed_matches: number;
  is_paused: boolean;
  required_match_count: number;
  map_rotation: string[];
  match_plan: TournamentMatchPlanRowApi[];
}

export interface TournamentMatchFlowApi extends TournamentActiveMatchApi {
  paused_at: string | null;
  resumed_at: string | null;
  last_match_completed_at: string | null;
}

export interface LiveControlData {
  match_number: number;
  required_match_count: number;
  map_rotation: string[];
  current_match_map: string;
  match_plan: TournamentMatchPlanRowApi[];
  flow_state: 'next_match_pending' | 'match_live' | 'match_completed' | 'paused' | 'tournament_completed';
  status_message: string;
  next_match_number: number | null;
  next_match_map: string | null;
  is_paused: boolean;
  entries: LiveControlEntryApi[];
  scoring: {
    kill_points_per_kill: number;
    placement: Record<string, number>;
  };
}

export interface PrizeDistributionEntryApi {
  id: string;
  position: number;
  amount: number;
  user_id: string;
  username: string;
  team_id: string | null;
  team_name: string | null;
  transaction_id: string | null;
  created_at: string;
}

export interface PrizeDistributionApi {
  id: string;
  tournament_id: string;
  match_id: string;
  triggered_by_id: string | null;
  status: 'credited' | 'failed';
  total_distributed: number;
  summary: {
    positions?: Array<{
      position: number;
      team_id: string;
      team_name: string;
      team_size: string;
      position_prize: number;
      recipients: Array<{
        user_id: string;
        username: string;
        amount: number;
      }>;
    }>;
  } | null;
  created_at: string;
  credited_at: string | null;
  entries: PrizeDistributionEntryApi[];
}

export interface LiveControlUpdatePayload {
  match_number?: number;
  mark_completed?: boolean;
  entries: Array<{
    team_id: string;
    placement: number | null;
    kills: number;
  }>;
}

export type RoomCodeRecipientMode =
  | 'team_captains'
  | 'team_players'
  | 'selected_team_captains'
  | 'selected_team_players'
  | 'solo_players'
  | 'selected_solo_players';

export interface RoomCodeRecipientUserApi {
  user_id: string;
  username: string;
  email: string;
}

export interface RoomCodeRecipientTeamApi {
  team_id: string;
  team_name: string;
  captain: RoomCodeRecipientUserApi;
  players: RoomCodeRecipientUserApi[];
}

export interface RoomCodeRecipientsResponseApi {
  team_size: 'solo' | 'duo' | 'squad';
  recipient_modes: {
    team: RoomCodeRecipientMode[];
    solo: RoomCodeRecipientMode[];
  };
  teams: RoomCodeRecipientTeamApi[];
  solo_players: Array<RoomCodeRecipientUserApi & { team_id: string; team_name: string }>;
  summary: {
    team_count: number;
    captain_count: number;
    team_player_count: number;
    solo_player_count: number;
  };
}

export interface RoomCodeEmailDeliveryApi {
  id: string;
  dispatch_id: string;
  tournament_id: string;
  match_id: string | null;
  team_id: string | null;
  recipient_user_id: string | null;
  recipient_email: string;
  recipient_username: string | null;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  attempt_count: number;
  last_attempt_at: string | null;
  sent_at: string | null;
  failed_at: string | null;
  error_message: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface RoomCodeEmailDispatchApi {
  id: string;
  tournament_id: string;
  match_id: string | null;
  created_by_id: string | null;
  created_by_username: string | null;
  recipient_mode: RoomCodeRecipientMode;
  recipient_filters: Record<string, unknown>;
  match_number: number;
  room_code: string;
  room_password: string | null;
  instructions: string | null;
  custom_message: string | null;
  status: 'sent' | 'partial' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  recent_deliveries: RoomCodeEmailDeliveryApi[];
}

export interface RoomCodeEmailSendPayload {
  match_number: number;
  room_code: string;
  room_password?: string;
  instructions?: string;
  custom_message?: string;
  recipient_mode: RoomCodeRecipientMode;
  selected_team_ids?: string[];
  selected_user_ids?: string[];
  force_resend?: boolean;
}

export interface KillFeedCreatePayload {
  attacker_team_id: string;
  victim_team_name: string;
  kills?: number;
}

export interface TournamentTeam extends Team {
  captain_profile?: Pick<Profile, 'id' | 'username' | 'avatar_url'>;
}

type TournamentUpdatePayload = Partial<
  Omit<Tournament, 'id' | 'organizer_id' | 'created_at' | 'updated_at'>
>;

export interface PlayerDashboardData {
  stats: {
    active_registrations: number;
    team_members: number;
    deposit_balance?: number;
    winning_balance?: number;
    wallet_balance: number;
    total_earnings: number;
  };
  active_tournaments: Tournament[];
  upcoming_tournament: Tournament | null;
  schedule: Tournament[];
  team_roster: Array<{ id: string; username: string; is_captain: boolean }>;
}

export interface OrganizerDashboardData {
  stats: {
    total_entries_collected: number;
    prizes_distributed: number;
    net_revenue: number;
    active_tournaments: number;
  };
  tenant_context: {
    active_tenant: OrganizerTenantRecord | null;
    tenants: OrganizerTenantRecord[];
  };
  tournaments: Tournament[];
  recent_registrations: Array<{ team: string; tournament: string; time: string }>;
}

export interface PlayerRegisteredTournament {
  registration_id: string;
  registered_at: string;
  payment_status: 'pending' | 'paid' | 'refunded';
  approval_status: 'pending' | 'approved' | 'rejected';
  slot_number: number | null;
  team: {
    id: string;
    name: string;
    tag: string | null;
    logo_url: string | null;
  };
  tournament: Tournament;
}

export interface PlayerTournamentsData {
  registered: PlayerRegisteredTournament[];
  discover: Tournament[];
}

export interface PlayerTeamMember {
  id: string;
  username: string;
  avatar_url: string | null;
  in_game_name: string;
  is_captain: boolean;
  optimistic?: boolean;
}

export interface PlayerTeamInvitation {
  id: string;
  team_id: string;
  team_name: string;
  team_tag: string | null;
  team_logo_url: string | null;
  invited_user_id: string;
  invited_user_username: string;
  invited_user_email: string;
  invited_user_avatar_url: string | null;
  invited_by_id: string;
  invited_by_username: string;
  in_game_name: string;
  message: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  responded_at: string | null;
  created_at: string;
  updated_at: string;
  optimistic?: boolean;
}

export interface PlayerTeamJoinRequest {
  id: string;
  team_id: string;
  team_name: string;
  team_tag: string | null;
  team_logo_url: string | null;
  player_id: string;
  player_username: string;
  player_email: string;
  player_avatar_url: string | null;
  player_display_name: string | null;
  player_bgmi_uid: string | null;
  player_ff_uid: string | null;
  player_created_at: string;
  in_game_name: string | null;
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  reviewed_by_id: string | null;
  reviewed_by_username: string | null;
  review_note: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlayerTeam {
  id: string;
  name: string;
  tag: string | null;
  logo_url: string | null;
  is_captain: boolean;
  captain: {
    id: string;
    username: string;
    avatar_url: string | null;
  };
  tournament: {
    id: string;
    title: string;
    status: string;
    game: string;
    start_date: string | null;
  } | null;
  members: PlayerTeamMember[];
  member_count: number;
  min_members_required: number;
  max_members_allowed: number;
  is_ready_for_registration: boolean;
  pending_invitations: PlayerTeamInvitation[];
  incoming_join_requests: PlayerTeamJoinRequest[];
}

export interface CaptaincyRequest {
  id: string;
  requested_team_name: string;
  requested_team_tag: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlayerTeamsData {
  teams: PlayerTeam[];
  incoming_invitations: PlayerTeamInvitation[];
  outgoing_join_requests: PlayerTeamJoinRequest[];
  can_create_team: boolean;
  can_request_captaincy: boolean;
  captain_assignment_required: boolean;
  pending_captaincy_request: CaptaincyRequest | null;
  team_constraints: {
    min_members: number;
    max_members: number;
  };
}

export interface CreatePlayerTeamPayload {
  name: string;
  tag?: string;
  logo_url?: string;
  request_captaincy?: boolean;
}

export interface CreatePlayerTeamResponse {
  detail?: string;
  team?: PlayerTeam;
  captaincy_request?: CaptaincyRequest;
}

export interface UpdatePlayerTeamPayload {
  name?: string;
  tag?: string | null;
  logo_url?: string | null;
}

export interface AddPlayerTeamMemberPayload {
  identifier: string;
  in_game_name: string;
}

export interface SendPlayerTeamInviteResponse {
  detail: string;
  team: PlayerTeam;
  invitation: PlayerTeamInvitation;
}

export interface TeamSearchResult {
  id: string;
  name: string;
  tag: string | null;
  logo_url: string | null;
  captain: {
    id: string;
    username: string;
    avatar_url: string | null;
    display_name: string | null;
  };
  member_count: number;
  max_members_allowed: number;
  open_slots: number;
  is_full: boolean;
  tournament: {
    id: string;
    title: string;
    status: string;
    game: string;
  } | null;
  can_request_join: boolean;
  has_pending_invitation: boolean;
  latest_join_request: {
    id: string;
    status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
    created_at: string;
    updated_at: string;
    review_note: string | null;
  } | null;
}

export interface TeamSearchResponse {
  results: TeamSearchResult[];
  team_constraints: {
    min_members: number;
    max_members: number;
  };
  player_can_join_team: boolean;
}

export interface PlayerTeammateCandidate {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
  eligible: boolean;
  reason: string;
}

export interface PlayerWalletTransaction {
  id: string;
  type: TransactionType;
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  metadata?: Record<string, unknown>;
  invoice_number?: string | null;
  invoice_download_url?: string | null;
  created_at: string;
  tournament: {
    id: string;
    title: string;
  } | null;
}

export interface PlayerWalletData {
  wallet_balance: number;
  deposit_balance: number;
  winning_balance: number;
  topup_enabled?: boolean;
  summary: {
    prize_total: number;
    entry_total: number;
    deposit_total: number;
    referral_total: number;
  };
  withdrawal_limits: PlayerWithdrawalLimits;
  withdrawals: PlayerWithdrawalRecord[];
  // KYC / withdrawal gate fields
  kyc_mode: 'full' | 'phone_only';
  kyc_enabled: boolean;
  kyc_status: string;
  kyc_verified: boolean;
  kyc_required: boolean;
  phone_otp_supported?: boolean;
  phone_verification_required: boolean;
  withdrawal_otp_verification_enabled: boolean;
  phone_verified: boolean;
  phone_verification_session_id?: string | null;
  admin_upi: string | null;
  winning_history: Array<{
    id: string;
    amount: number;
    position: number | null;
    match_id: string | null;
    team_id: string | null;
    description: string;
    created_at: string;
    tournament: {
      id: string;
      title: string;
    } | null;
  }>;
  transactions: PlayerWalletTransaction[];
}

export interface PlayerReputationBadge {
  code: string;
  label: string;
  description: string;
  tier: 'bronze' | 'silver' | 'gold';
}

export interface PlayerReputationTournament {
  registration_id: string;
  registered_at: string;
  approval_status: 'pending' | 'approved' | 'rejected';
  payment_status: 'pending' | 'paid' | 'refunded';
  slot_number: number | null;
  tournament: {
    id: string;
    title: string;
    game: 'bgmi' | 'freefire' | 'cod_mobile';
    status: 'draft' | 'open' | 'ongoing' | 'completed' | 'cancelled';
    start_date: string | null;
    prize_pool: number;
  };
  team: {
    id: string;
    name: string;
    tag: string | null;
    logo_url: string | null;
  };
  performance: {
    kills: number;
    points: number;
    best_placement: number | null;
    prize_amount: number;
    prize_position: number | null;
  };
}

export interface PlayerReputation {
  profile: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    role: 'player' | 'captain';
    account_age_days: number;
  };
  stats: {
    registered_tournaments: number;
    completed_tournaments: number;
    matches_played: number;
    wins: number;
    top_three_finishes: number;
    win_rate: number;
    total_kills: number;
    total_points: number;
    average_placement: number | null;
    best_placement: number | null;
    prize_total: number;
    team_count: number;
  };
  verification: {
    email_verified: boolean;
    phone_verified: boolean;
    kyc_verified: boolean;
    kyc_status: string;
  };
  referrals: {
    total_invites: number;
    successful_invites: number;
    rank: number | null;
    total_ranked: number;
    percentile: number | null;
  };
  fair_play: {
    score: number;
    label: 'Excellent' | 'Strong' | 'Building' | 'Needs Review';
    signals: string[];
    penalties: string[];
  };
  badges: PlayerReputationBadge[];
  past_tournaments: PlayerReputationTournament[];
}

export interface PlayerWithdrawalLimits {
  min_per_request: number;
  max_per_request: number;
  max_daily_amount: number;
  max_daily_attempts: number;
  used_today: number;
  remaining_today: number;
  attempts_used_today: number;
  remaining_attempts_today: number;
  has_pending_request: boolean;
}

export interface PlayerWithdrawalRecord {
  id: string;
  user_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  payout_reference: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  payout_method: 'upi' | 'bank' | null;
  payout_destination:
    | {
      method: 'upi';
      upi_id: string | null;
      upi_id_masked: string | null;
    }
    | {
      method: 'bank';
      bank_account_name: string | null;
      bank_account_number: string | null;
      bank_account_number_masked: string | null;
      bank_ifsc: string | null;
    }
    | null;
  requested_at: string;
  processed_at: string | null;
  processed_by_id: string | null;
  receipt_download_url?: string | null;
}

export interface WithdrawalRequestPayload {
  amount: number;
  payout_method: 'upi' | 'bank';
  upi_id?: string;
  bank_account_name?: string;
  bank_account_number?: string;
  bank_ifsc?: string;
  // KYC-off mode: verified phone session ID
  phone_session_id?: string;
}

// KYC types
export type KYCStatus =
  | 'not_started' | 'pan_submitted' | 'pan_verified' | 'pan_failed'
  | 'aadhaar_otp_sent' | 'aadhaar_submitted' | 'aadhaar_verified' | 'aadhaar_failed'
  | 'under_review' | 'verified' | 'rejected';

export interface KYCProfile {
  id: string;
  status: KYCStatus;
  pan_number: string | null;
  pan_name: string | null;
  pan_dob: string | null;
  pan_verified_at: string | null;
  aadhaar_number_last4: string | null;
  aadhaar_name: string | null;
  aadhaar_dob: string | null;
  aadhaar_verified_at: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface KYCStatusResponse {
  kyc: KYCProfile;
  is_verified: boolean;
  next_step: string;
  can_withdraw: boolean;
}

export interface PhoneVerificationSession {
  id: string;
  status: 'pending' | 'verified' | 'expired' | 'failed';
  phone_masked: string;
  verified_at: string | null;
  expires_at: string;
}

export interface PhoneOTPRequestResponse {
  detail: string;
  session_id: string;
  expires_in_minutes: number;
}

export interface PhoneOTPVerifyResponse {
  detail: string;
  verified: boolean;
  session_id: string;
  phone_number: string;
}

export interface AdminDashboardData {
  platform_stats: {
    total_users: number;
    active_tournaments: number;
    verified_organizers: number;
    platform_revenue: number;
  };
  tournaments: Tournament[];
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    tournaments: number;
    revenue: number;
    verified: boolean;
  }>;
  pending_actions: Array<unknown>;
  system_status: Array<{ label: string; status: string }>;
}

export interface AdminObservabilitySnapshot {
  counters: Record<string, number>;
  gauges: Record<string, number>;
  slow_endpoints: Array<{
    ts: string;
    endpoint: string;
    status_code: number;
    response_time_ms: number;
    db_query_count: number;
  }>;
  recent_events: Array<Record<string, unknown>>;
  leaderboard_rebuild_times: Array<{
    ts: string;
    tournament_id: string | null;
    duration_ms: number;
  }>;
  celery_queue_length: Record<string, number>;
  redis_memory: {
    used_memory: number;
    used_memory_human: string;
    maxmemory_human: string;
    mem_fragmentation_ratio: number;
  };
  postgres_slow_queries: {
    count: number;
    samples: Array<{ query: string; age_seconds: number }>;
  };
}

export interface AdminTenantRecord {
  id: string;
  owner_id: string;
  owner_username: string;
  owner_email: string;
  name: string;
  slug: string;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string;
  description: string | null;
  verified: boolean;
  tournaments: number;
  revenue: number;
  created_at: string;
}

export interface AdminOrganizerOption {
  id: string;
  username: string;
  email: string;
}

export interface CreateAdminTenantPayload {
  owner_id: string;
  name: string;
  slug?: string;
  logo_url?: string;
  banner_url?: string;
  primary_color?: string;
  description?: string;
  is_verified?: boolean;
}

export interface OrganizerTenantRecord {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string;
  description: string | null;
  verified: boolean;
  tournaments: number;
  revenue: number;
  created_at: string;
}

export interface UpdateOrganizerTenantPayload {
  name?: string;
  slug?: string;
  logo_url?: string;
  banner_url?: string;
  primary_color?: string;
  description?: string;
}

export interface AdminUserSummary {
  total_users: number;
  players: number;
  captains: number;
  organizers: number;
  admins: number;
  active_users: number;
  inactive_users: number;
}

export interface AdminUserRecord {
  id: string;
  full_name: string;
  display_name: string | null;
  username: string;
  email: string;
  phone_number: string | null;
  role: 'player' | 'captain' | 'organizer' | 'admin';
  winning_balance: number;
  wallet_balance: number;
  is_email_verified: boolean;
  phone_verified: boolean;
  kyc_status: string;
  kyc_verified: boolean;
  is_active: boolean;
  pending_captaincy_request: boolean;
  created_at: string;
}

export interface AdminUsersResponse {
  summary: AdminUserSummary;
  results: AdminUserRecord[];
}

export interface AdminCaptainAssignmentResponse {
  detail: string;
  user: AdminUserRecord;
}

export interface AdminUserMutationPayload {
  username?: string;
  email?: string;
  password?: string;
  role?: 'player' | 'captain' | 'organizer' | 'admin';
  full_name?: string | null;
  display_name?: string | null;
  phone_number?: string | null;
  dob?: string | null;
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say' | null;
  is_active?: boolean;
  is_email_verified?: boolean;
}

export interface AdminUserDetailResponse {
  user: AdminUserRecord;
  kyc: {
    status: string;
    is_verified: boolean;
    reviewed_at: string | null;
    rejection_reason: string | null;
  };
  verification: {
    email_verified: boolean;
    phone_verified: boolean;
    phone_number: string | null;
    phone_verified_at: string | null;
  };
  teams: Array<{
    id: string;
    name: string;
    tag: string | null;
    logo_url: string | null;
    member_count: number;
    is_captain: boolean;
    tournament: {
      id: string;
      title: string;
      status: string;
      game: string;
    } | null;
  }>;
  tournament_history: Array<{
    registration_id: string;
    registered_at: string;
    payment_status: string;
    approval_status: string;
    slot_number: number | null;
    team: {
      id: string;
      name: string;
      tag: string | null;
    };
    tournament: {
      id: string;
      title: string;
      status: string;
      game: string;
      team_size: string;
      start_date: string | null;
    };
  }>;
}

export interface AdminTournamentSummary {
  total: number;
  draft: number;
  open: number;
  ongoing: number;
  completed: number;
  cancelled: number;
}

export interface AdminTournamentListResponse {
  summary: AdminTournamentSummary;
  results: Tournament[];
}

export interface AdminTournamentDetailResponse {
  tournament: Tournament;
  required_match_count: number;
  map_rotation: string[];
  match_schedule: TournamentMatchPlanRowApi[];
  registrations: Array<{
    id: string;
    slot_number: number | null;
    payment_status: 'pending' | 'paid' | 'refunded';
    approval_status: 'pending' | 'approved' | 'rejected';
    registered_at: string;
    team: {
      id: string;
      name: string;
      tag: string | null;
      logo_url: string | null;
      captain_username: string;
      member_count: number;
    };
    players: Array<{
      user_id: string;
      username: string;
      email: string;
      in_game_name: string;
    }>;
  }>;
  registration_summary: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
  };
  winners: Array<{
    position: number;
    team_id: string;
    team_name: string;
    total_points: number;
    kills: number;
    placement_points: number;
    kill_points: number;
    prize_amount: number;
  }>;
}

export interface AdminFinanceTransactionRecord {
  id: string;
  type: string;
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  created_at: string;
  metadata?: Record<string, unknown>;
  invoice_number?: string | null;
  promo_code?: string | null;
  user_id: string;
  user_username: string;
  user_email: string;
  tournament_id: string | null;
  tournament_title: string | null;
}

export interface AdminFinanceData {
  summary: {
    platform_revenue: number;
    entry_fees: number;
    deposits: number;
    prize_payouts: number;
    refunds: number;
    referral_bonuses: number;
    organizer_collections: number;
    wallet_debits: number;
    total_count: number;
    pending_count: number;
    failed_count: number;
    success_count: number;
  };
  applied_filters?: {
    status: string;
    type: string;
    q: string;
    date_from: string | null;
    date_to: string | null;
  };
  transactions: AdminFinanceTransactionRecord[];
}

export interface PromoApplication {
  id: string;
  code: string;
  title: string;
  campaign_type: 'entry_fee' | 'wallet_topup' | 'first_topup_bonus' | 'referral_campaign' | 'seasonal';
  discount_amount: number;
  bonus_amount: number;
  original_amount: number;
  final_amount: number;
  message: string | null;
}

export interface CashfreeOrderResponse {
  transaction_id?: string;
  order_id?: string;
  cf_order_id?: string;
  payment_session_id?: string;
  requires_payment?: boolean;
  amount?: number;
  currency?: string;
  name?: string;
  description?: string;
  base_amount: number;
  fee_percent?: number;
  fee_amount?: number;
  total_amount: number;
  detail?: string;
  promo?: PromoApplication | null;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
}

export interface AdminPromoCode {
  id: string;
  code: string;
  title: string;
  campaign_type: PromoApplication['campaign_type'];
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  max_discount_amount: number;
  min_order_amount: number;
  bonus_amount: number;
  total_usage_limit: number;
  per_user_limit: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_by_username: string | null;
  redemption_count: number;
  created_at: string;
  updated_at: string;
}

export type AdminPromoCodePayload = Omit<
  AdminPromoCode,
  'id' | 'created_by_username' | 'redemption_count' | 'created_at' | 'updated_at'
>;

export interface AdminPromoRedemption {
  id: string;
  code: string;
  campaign_type: PromoApplication['campaign_type'];
  original_amount: number;
  discount_amount: number;
  bonus_amount: number;
  metadata: Record<string, unknown>;
  redeemed_at: string;
  username: string;
  user_email: string;
  transaction_id: string | null;
  transaction_status: 'pending' | 'success' | 'failed' | null;
}

export interface WalletTopupVerifyPayload {
  transaction_id: string;
  cashfree_order_id?: string;
}

export interface OrganizerFinanceRecord {
  id: string;
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  created_at: string;
  payment_method?: string;
  player?: {
    id: string;
    username: string;
    email: string;
  };
  winner?: {
    id: string;
    username: string;
    email: string;
  };
  tournament: {
    id: string;
    title: string;
  } | null;
  type?: string;
  metadata?: Record<string, unknown>;
}

export interface OrganizerFinanceData {
  summary: {
    wallet_balance: number;
    deposit_balance?: number;
    winning_balance?: number;
    participant_collections: number;
    wallet_topups: number;
    wallet_debits: number;
    payouts_successful: number;
    payouts_pending: number;
    refunds_issued: number;
  };
  participant_payments: OrganizerFinanceRecord[];
  payouts: OrganizerFinanceRecord[];
  wallet_transactions: OrganizerFinanceRecord[];
}

export interface AdminWithdrawalRecord extends PlayerWithdrawalRecord {
  user: {
    id: string;
    username: string;
    email: string;
  };
  risk_review?: PaymentRiskReviewRecord | null;
  processed_by_username: string | null;
}

export interface AdminWithdrawalData {
  summary: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
    risk_pending_review?: number;
  };
  results: AdminWithdrawalRecord[];
}

export interface AdminPaymentRiskQueueData {
  summary: {
    pending_review: number;
    approved: number;
    rejected: number;
    auto_cleared: number;
    total: number;
  };
  results: PaymentRiskReviewRecord[];
}

export interface AdminPlatformSettings {
  website_name: string;
  website_logo: string | null;
  favicon_icon: string | null;
  support_email: string | null;
  maintenance_mode: boolean;
  registrations_enabled: boolean;
  tournaments_visible: boolean;
  facebook_auth_enabled: boolean;
  discord_auth_enabled: boolean;
  gst_enabled: boolean;
  gst_percentage: number;
  kyc_enabled: boolean;
  withdrawal_admin_upi: string | null;
  withdrawal_otp_verification_enabled: boolean;
  updated_at: string;
}

export interface PromotionalEmailFilters {
  role?: 'all' | 'player' | 'captain';
  active_only?: boolean;
  email_verified?: boolean;
  phone_verified?: boolean;
  kyc_verified?: boolean;
}

export interface PromotionalEmailRequestPayload {
  recipient_mode: 'all_players' | 'selected_player' | 'filtered_players';
  selected_user_id?: string | null;
  filters?: PromotionalEmailFilters;
  subject: string;
  body: string;
}

export interface PromotionalEmailPreviewResponse {
  preview: {
    subject: string;
    body: string;
    html: string;
  };
  recipient_summary: {
    recipient_mode: 'all_players' | 'selected_player' | 'filtered_players';
    total: number;
    sample: Array<{
      id: string;
      username: string;
      email: string;
    }>;
  };
}

export interface PromotionalEmailDeliveryRecord {
  id: string;
  recipient_email: string;
  recipient_username: string | null;
  status: 'pending' | 'sent' | 'failed';
  failure_reason: string | null;
  attempts: number;
  sent_at: string | null;
  created_at: string;
}

export interface PromotionalEmailCampaignRecord {
  id: string;
  recipient_mode: 'all_players' | 'selected_player' | 'filtered_players';
  recipient_filters: Record<string, unknown>;
  subject: string;
  body: string;
  status: 'sent' | 'partial' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  created_by_username: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  recent_deliveries?: PromotionalEmailDeliveryRecord[];
}

export interface AdminNotificationDispatchFilters {
  role?: 'all' | 'player' | 'captain';
  active_only?: boolean;
  email_verified?: boolean;
  phone_verified?: boolean;
  kyc_verified?: boolean;
}

export interface AdminNotificationDispatchPayload {
  recipient_mode: 'all_players' | 'selected_player' | 'filtered_players' | 'tournament_participants';
  selected_user_id?: string | null;
  tournament_id?: string | null;
  filters?: AdminNotificationDispatchFilters;
  notification_type:
    | 'tournament_update'
    | 'payment_update'
    | 'withdrawal_update'
    | 'referral_reward'
    | 'general_announcement'
    | 'promotional_offer'
    | 'account_alert';
  title: string;
  message: string;
}

export interface AdminNotificationDeliveryRecord {
  id: string;
  recipient_username: string | null;
  status: 'sent' | 'failed';
  error_message: string | null;
  created_at: string;
}

export interface AdminNotificationDispatchRecord {
  id: string;
  recipient_mode: 'all_players' | 'selected_player' | 'filtered_players' | 'tournament_participants';
  notification_type:
    | 'tournament_update'
    | 'payment_update'
    | 'withdrawal_update'
    | 'referral_reward'
    | 'general_announcement'
    | 'promotional_offer'
    | 'account_alert';
  title: string;
  message: string;
  recipient_filters: Record<string, unknown>;
  status: 'sent' | 'partial' | 'failed';
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  created_by_username: string | null;
  target_tournament_id: string | null;
  target_tournament_title: string | null;
  sent_at: string | null;
  created_at: string;
  recent_deliveries?: AdminNotificationDeliveryRecord[];
}

export interface PublicSiteSettings {
  website_name: string;
  website_logo: string | null;
  favicon_icon: string | null;
  support_email: string | null;
  maintenance_mode: boolean;
  facebook_auth_enabled: boolean;
  discord_auth_enabled: boolean;
  gst_enabled: boolean;
  gst_percentage: number;
  kyc_enabled: boolean;
  withdrawal_admin_upi: string | null;
  withdrawal_otp_verification_enabled: boolean;
  updated_at: string;
}

export interface AdminSiteSettings extends PublicSiteSettings {
  support_email: string | null;
  registrations_enabled: boolean;
  tournaments_visible: boolean;
}

export interface ImageUploadResponse {
  url: string;
  thumbnail_url: string | null;
  file_id: string;
  file_path: string;
  width: number | null;
  height: number | null;
  size: number;
  original_size: number;
  was_resized: boolean;
  content_type: string;
}

export interface NewsPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_image_url: string | null;
  category: 'bgmi' | 'free_fire' | 'cod_mobile' | 'general';
  category_label: string;
  content_type: 'news' | 'game_guide' | 'tournament_recap' | 'winner_interview';
  content_type_label: string;
  tags: string[];
  source_name: string | null;
  source_url: string | null;
  read_time_minutes: number;
  seo_title: string | null;
  seo_description: string | null;
  canonical_url: string | null;
  share_image_url: string | null;
  seo: {
    title: string;
    description: string;
    canonical_url: string;
    image_url: string | null;
    type: 'article';
    content_type: NewsPost['content_type'];
    content_type_label: string;
    category: NewsPost['category'];
    category_label: string;
    tags: string[];
    published_at: string | null;
    updated_at: string;
  };
  is_published: boolean;
  published_at: string | null;
  author_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewsPostPayload {
  title: string;
  excerpt: string;
  content: string;
  cover_image_url?: string | null;
  category?: NewsPost['category'];
  content_type?: NewsPost['content_type'];
  tags?: string[];
  source_name?: string | null;
  source_url?: string | null;
  read_time_minutes?: number;
  seo_title?: string | null;
  seo_description?: string | null;
  canonical_url?: string | null;
  share_image_url?: string | null;
  is_published: boolean;
  published_at?: string | null;
}

export interface NewsTaxonomyOption {
  value: string;
  label: string;
}

export interface NewsTaxonomy {
  categories: NewsTaxonomyOption[];
  content_types: NewsTaxonomyOption[];
}

export interface ReferralsOverview {
  referral_code: ReferralCode | null;
  summary: {
    total_invites: number;
    unique_successful_invites: number;
    pending_invites: number;
    invalid_invites: number;
    total_rewards_earned: number;
  };
  progress: {
    current_level: {
      id: string;
      tier_number: number;
      title: string;
      description: string | null;
    } | null;
    completed_invites: number;
    required_invites: number;
    remaining_invites: number;
    current_reward_amount: number;
    all_levels_completed: boolean;
    level_index: number;
  };
  milestones: Array<SeasonPassTierWithClaim & { status: 'completed' | 'active' | 'locked'; cycle_index: number | null }>;
  referrals: Referral[];
  rewards: SeasonPassClaimHistory[];
  rules: {
    unique_signup_required: boolean;
    counting_note: string;
  };
}

export interface NotificationsResponse {
  results: AppNotification[];
  unread_count: number;
}

export interface PushNotificationConfig {
  enabled: boolean;
  public_key: string;
  active_subscription_count: number;
}

export interface BrowserPushSubscriptionPayload {
  endpoint: string;
  expiration_time?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface SeasonPassTierWithClaim extends SeasonPassTier {
  claimed: boolean;
  claimed_at: string | null;
  status?: 'completed' | 'active' | 'locked';
  cycle_index?: number | null;
}

export interface SeasonPassClaimHistory {
  id: string;
  tier: SeasonPassTier;
  reward_amount: number;
  status: 'credited' | 'failed';
  cycle_index: number;
  required_invites: number;
  invites_count: number;
  metadata: Record<string, unknown>;
  claimed_at: string;
}

export interface ReferralProgressResponse {
  progress: ReferralsOverview['progress'];
  summary: ReferralsOverview['summary'];
  milestones: ReferralsOverview['milestones'];
}

export interface ReferralInviteHistoryResponse {
  summary: ReferralsOverview['summary'];
  results: Referral[];
}

export interface ReferralRewardHistoryResponse {
  total_rewards_earned: number;
  results: SeasonPassClaimHistory[];
}

export type AchievementStatus = 'locked' | 'unlocked' | 'claimed';
export type AchievementCategory = 'streak' | 'tournament' | 'referral' | 'verification' | 'season';
export type AchievementBadgeTier = 'bronze' | 'silver' | 'gold';

export interface AchievementRecord {
  id: string;
  code: string;
  title: string;
  description: string;
  category: AchievementCategory;
  trigger:
    | 'daily_streak'
    | 'first_tournament'
    | 'first_win'
    | 'top_10_finish'
    | 'successful_invites'
    | 'profile_verified';
  badge_tier: AchievementBadgeTier;
  target_value: number;
  xp_reward: number;
  wallet_reward: number;
  wallet_bucket: 'deposit' | 'winning';
  progress_current: number;
  progress_target: number;
  progress_percent: number;
  status: AchievementStatus;
  unlocked_at: string | null;
  claimed_at: string | null;
  xp_awarded: number;
  wallet_awarded: number;
}

export interface AchievementsOverview {
  xp: {
    total: number;
    level: number;
    current_level_xp: number;
    next_level_xp: number;
    progress_percent: number;
  };
  daily_streak: {
    current: number;
    checked_in_today: boolean;
    last_check_in_date: string | null;
  };
  summary: {
    total: number;
    locked: number;
    unlocked: number;
    claimed: number;
    claimable_wallet: number;
    claimable_xp: number;
  };
  season_pass: ReferralsOverview['progress'] & {
    total_tiers: number;
    completed_tiers: number;
  };
  achievements: AchievementRecord[];
}

export type SupportTicketCategory =
  | 'payment_not_credited'
  | 'withdrawal_not_received'
  | 'tournament_entry_issue';

export type SupportTicketStatus = 'open' | 'in_review' | 'resolved' | 'closed';

export type SupportTicketPriority = 'high' | 'medium';

export interface SupportTicketAttachmentInput {
  file_url: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
}

export interface SupportTicketAttachment extends SupportTicketAttachmentInput {
  id: string;
  created_at: string;
}

export interface SupportTicketMessage {
  id: string;
  sender_id: string | null;
  sender_username: string | null;
  sender_avatar_url: string | null;
  sender_role: 'player' | 'agent' | 'system';
  message: string;
  is_internal: boolean;
  attachments: SupportTicketAttachment[];
  created_at: string;
}

export interface SupportTicketStatusEvent {
  id: string;
  from_status: SupportTicketStatus | null;
  to_status: SupportTicketStatus;
  changed_by_id: string | null;
  changed_by_username: string | null;
  note: string;
  created_at: string;
}

export interface SupportTicketSummary {
  id: string;
  ticket_number: string;
  user_name: string;
  user_email: string;
  category: SupportTicketCategory;
  category_label: string;
  priority: SupportTicketPriority;
  priority_label: string;
  status: SupportTicketStatus;
  status_label: string;
  subject: string;
  created_at: string;
  updated_at: string;
  sla_due_at: string;
  estimated_resolution_hours: number;
  is_reopen_allowed: boolean;
  is_sla_breached: boolean;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  user_id: string;
  user_name: string;
  user_email: string;
  user_phone: string | null;
  assigned_agent_id: string | null;
  assigned_agent_username: string | null;
  description: string;
  details: Record<string, unknown>;
  attachments: SupportTicketAttachment[];
  messages: SupportTicketMessage[];
  status_timeline: SupportTicketStatusEvent[];
  resolved_at: string | null;
  closed_at: string | null;
  reopened_until: string | null;
  last_player_reply_at: string | null;
  last_agent_reply_at: string | null;
}

export interface SupportTicketCreatePayload {
  category: SupportTicketCategory;
  subject?: string;
  description: string;
  details: Record<string, unknown>;
  attachments?: SupportTicketAttachmentInput[];
}

export interface SupportTicketMessagePayload {
  message?: string;
  attachments?: SupportTicketAttachmentInput[];
}

export interface SupportTicketManagePayload {
  status?: SupportTicketStatus;
  assigned_agent_id?: string | null;
  note?: string;
}

export interface SupportAttachmentUploadResponse extends SupportTicketAttachmentInput {
  file_id: string;
  file_path: string;
}

export interface ContactSubmissionPayload {
  name: string;
  email: string;
  phone_number?: string;
  subject: string;
  message: string;
}

export interface ContactSubmissionResponse {
  detail: string;
  submission_id: string;
  delivery_status: 'pending' | 'sent' | 'failed';
}

export type PaginatedResponse<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export interface PublicTournamentCalendarFilters {
  search?: string;
  game?: GameType | 'all';
  mode?: TeamSize | 'all';
  status?: 'all' | 'open' | 'ongoing';
  entry_type?: 'all' | 'free' | 'paid';
  organizer?: string;
  date_from?: string;
  date_to?: string;
  page?: string;
}

export interface TournamentTemplate {
  id: string;
  organizer_id: string;
  tenant_id: string | null;
  tenant?: string | null;
  name: string;
  description: string | null;
  preset_key: 'custom' | 'bgmi' | 'freefire' | 'cod_mobile';
  game: GameType;
  team_size: TeamSize;
  total_slots: number;
  entry_fee: number;
  prize_pool: number;
  prize_distribution: Record<string, number> | null;
  mvp_prize: number;
  rules: string | null;
  rule_pack: Record<string, unknown>;
  payout_split_rules: Record<string, number>;
  approval_mode: 'auto' | 'manual';
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface TournamentTemplatePreset {
  preset_key: 'bgmi' | 'freefire' | 'cod_mobile';
  name: string;
  description: string | null;
  game: GameType;
  team_size: TeamSize;
  total_slots: number;
  approval_mode: 'auto' | 'manual';
  entry_fee: number;
  prize_pool: number;
  prize_distribution: Record<string, number>;
  payout_split_rules: Record<string, number>;
  mvp_prize: number;
  map_rotation: string[];
  rule_pack: Record<string, unknown>;
}

export interface PaymentRiskReviewRecord {
  id: string;
  risk_type: 'withdrawal' | 'prize_payout';
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  status: 'pending_review' | 'approved' | 'rejected' | 'auto_cleared';
  score: number;
  signals: Record<string, unknown>;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_by_username?: string | null;
  reviewed_at: string | null;
  created_at: string;
  transaction_id?: string | null;
  withdrawal_id?: string | null;
  user?: {
    id: string;
    username: string;
    email: string;
  };
}

export interface TournamentBrandingKitRecord {
  id: string | null;
  tournament_id: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  logo_url: string | null;
  header_text: string | null;
  footer_text: string | null;
  is_enabled: boolean;
  updated_by_id: string | null;
  updated_at: string | null;
  created_at: string | null;
}

export interface TournamentSponsorSlotRecord {
  id: string;
  tournament_id: string;
  tenant_id: string | null;
  sponsor_name: string;
  slot_name: string;
  placement: 'hero' | 'sidebar' | 'footer' | 'bracket' | 'stream';
  image_url: string;
  click_url: string | null;
  cta_text: string | null;
  priority: number;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  max_impressions: number | null;
  impressions_count: number;
  clicks_count: number;
  metadata: Record<string, unknown>;
  created_by_id: string | null;
  is_visible_now: boolean;
  created_at: string;
  updated_at: string;
}

let refreshPromise: Promise<boolean> | null = null;

function getDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;

  const generated = generateUUID();
  localStorage.setItem(DEVICE_ID_KEY, generated);
  return generated;
}

export function clearTokens() {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
  localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
}

clearTokens();

async function parseResponse(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }

  const text = await response.text();
  return text ? { detail: text } : null;
}

async function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(`${API_BASE_URL}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      if (!response.ok) {
        clearTokens();
        return false;
      }

      await parseResponse(response);
      return true;
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

async function apiRequest<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  if (!API_BASE_URL) {
    throw new ApiError(
      500,
      'API base URL is not configured. Set VITE_API_BASE_URL to your backend URL (for example: https://api.yourdomain.com/api).'
    );
  }

  const headers = new Headers(init.headers);
  const isFormDataBody = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!headers.has('Content-Type') && init.body && !isFormDataBody) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: init.credentials ?? 'include',
  });

  if (response.status === 401 && auth) {
    const refreshed = await refreshSession();
    if (refreshed) {
      const retry = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers,
        credentials: init.credentials ?? 'include',
      });

      if (!retry.ok) {
        const retryError = await parseResponse(retry);
        throw new ApiError(retry.status, extractErrorMessage(retryError));
      }

      if (retry.status === 204) return null as T;
      return parseResponse(retry) as Promise<T>;
    }
  }

  if (!response.ok) {
    const errorData = await parseResponse(response);
    throw new ApiError(response.status, extractErrorMessage(errorData));
  }

  if (response.status === 204) {
    return null as T;
  }

  return parseResponse(response) as Promise<T>;
}

function normalizeArrayResponse<T>(payload: T[] | PaginatedResponse<T>): T[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (payload && Array.isArray(payload.results)) {
    return payload.results;
  }
  return [];
}

export const authApi = {
  async login(email: string, password: string) {
    const data = await apiRequest<LoginResponse>(
      '/auth/login/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify({ email, password }),
      },
      false
    );

    clearTokens();
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  async register(payload: RegisterPayload) {
    const data = await apiRequest<AuthPayload>(
      '/auth/register/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );

    return data;
  },

  async googleAuth(payload: GoogleAuthPayload) {
    const data = await apiRequest<LoginResponse>(
      '/auth/google/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify(payload),
      },
      false
    );

    clearTokens();
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  connectGoogle(payload: GoogleConnectPayload) {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/google/connect/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  disconnectGoogle() {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/google/connect/',
      {
        method: 'DELETE',
      }
    );
  },

  async facebookAuth(payload: FacebookAuthPayload) {
    const data = await apiRequest<LoginResponse>(
      '/auth/facebook/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify(payload),
      },
      false
    );
    clearTokens();
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  async discordAuth(payload: DiscordAuthPayload) {
    const data = await apiRequest<LoginResponse>(
      '/auth/discord/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify(payload),
      },
      false
    );
    clearTokens();
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  connectDiscord(payload: DiscordConnectPayload) {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/discord/connect/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  disconnectDiscord() {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/discord/connect/',
      {
        method: 'DELETE',
      }
    );
  },

  connectFacebook(payload: FacebookConnectPayload) {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/facebook/connect/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  disconnectFacebook() {
    return apiRequest<{ message: string; user: AuthUser; profile: Profile }>(
      '/auth/facebook/connect/',
      {
        method: 'DELETE',
      }
    );
  },

  requestRegisterOtp(payload: RegisterPayload) {
    return apiRequest<OtpRequestResponse>(
      '/auth/register/request-otp/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  verifyRegisterOtp(payload: OtpVerifyPayload) {
    return apiRequest<AuthPayload>(
      '/auth/register/verify-otp/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  requestPasswordReset(payload: PasswordResetRequestPayload) {
    return apiRequest<{ message: string }>(
      '/auth/password-reset/request/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  confirmPasswordReset(payload: PasswordResetConfirmPayload) {
    return apiRequest<{ message: string }>(
      '/auth/password-reset/confirm/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  me() {
    return apiRequest<AuthPayload>('/auth/me/');
  },

  updateProfile(payload: ProfileUpdatePayload) {
    return apiRequest<AuthPayload>('/auth/me/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async logout() {
    try {
      await apiRequest('/auth/logout/', { method: 'POST' }, false);
    } catch {
      // Session may already be expired/invalid; local legacy state should still be cleared.
    } finally {
      clearTokens();
    }
  },
};

export const tournamentsApi = {
  calendar(params?: PublicTournamentCalendarFilters | Record<string, string>) {
    const searchParams = new URLSearchParams();
    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value && value !== 'all') {
        searchParams.set(key, value);
      }
    });
    const query = searchParams.toString();
    return apiRequest<PaginatedResponse<PublicTournamentCalendarItem>>(
      `/tournaments/calendar/${query ? `?${query}` : ''}`,
      { method: 'GET' },
      false,
    );
  },

  async list(params?: Record<string, string>) {
    const query = params
      ? `?${new URLSearchParams(params).toString()}`
      : '';
    const payload = await apiRequest<Tournament[] | PaginatedResponse<Tournament>>(
      `/tournaments/${query}`,
      { method: 'GET' }
    );
    return normalizeArrayResponse(payload);
  },

  detail(id: string) {
    return apiRequest<Tournament>(`/tournaments/${id}/`, { method: 'GET' });
  },

  teams(id: string) {
    return apiRequest<TournamentTeam[]>(`/tournaments/${id}/teams/`, { method: 'GET' });
  },

  leaderboard(id: string) {
    return apiRequest<LeaderboardEntryApi[]>(`/tournaments/${id}/leaderboard/`, { method: 'GET' });
  },

  matchPlan(id: string) {
    return apiRequest<TournamentMatchPlanApi>(`/tournaments/${id}/match-plan/`, { method: 'GET' });
  },

  activeMatch(id: string) {
    return apiRequest<TournamentActiveMatchApi>(`/tournaments/${id}/matches/active/`, { method: 'GET' });
  },

  setActiveMatch(id: string, matchNumber: number) {
    return apiRequest<TournamentActiveMatchApi>(`/tournaments/${id}/matches/active/`, {
      method: 'POST',
      body: JSON.stringify({ match_number: matchNumber }),
    });
  },

  matchFlow(id: string) {
    return apiRequest<TournamentMatchFlowApi>(`/tournaments/${id}/matches/flow/`, { method: 'GET' });
  },

  updateMatchFlow(id: string, action: 'pause' | 'resume' | 'start_next_match') {
    return apiRequest<TournamentMatchFlowApi>(`/tournaments/${id}/matches/flow/`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  liveControl(id: string, matchNumber = 1) {
    return apiRequest<LiveControlData>(`/tournaments/${id}/live-control/?match_number=${matchNumber}`, { method: 'GET' });
  },

  updateLiveControl(id: string, payload: LiveControlUpdatePayload) {
    return apiRequest<{
      ok: boolean;
      match_number: number;
      required_match_count: number;
      map_rotation: string[];
      current_match_map: string;
      match_plan: TournamentMatchPlanRowApi[];
      leaderboard: LeaderboardEntryApi[];
      prize_distribution: PrizeDistributionApi | null;
    }>(
      `/tournaments/${id}/live-control/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  prizeDistribution(id: string) {
    return apiRequest<PrizeDistributionApi>(`/tournaments/${id}/prize-distribution/`, { method: 'GET' });
  },

  killFeed(id: string) {
    return apiRequest<KillFeedEventApi[]>(`/tournaments/${id}/kill-feed/`, { method: 'GET' });
  },

  addKillFeed(id: string, payload: KillFeedCreatePayload) {
    return apiRequest<KillFeedEventApi>(`/tournaments/${id}/kill-feed/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  roomCodeEmailRecipients(id: string) {
    return apiRequest<RoomCodeRecipientsResponseApi>(`/tournaments/${id}/room-code-emails/recipients/`, {
      method: 'GET',
    });
  },

  roomCodeEmailHistory(id: string, matchNumber?: number) {
    const query = typeof matchNumber === 'number' ? `?match_number=${matchNumber}` : '';
    return apiRequest<{ count: number; results: RoomCodeEmailDispatchApi[] }>(
      `/tournaments/${id}/room-code-emails/${query}`,
      { method: 'GET' }
    );
  },

  sendRoomCodeEmails(id: string, payload: RoomCodeEmailSendPayload) {
    return apiRequest<{
      detail: string;
      dispatch: RoomCodeEmailDispatchApi;
      attempted: number;
      sent: number;
      failed: number;
      skipped: number;
    }>(`/tournaments/${id}/room-code-emails/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resendRoomCodeEmails(id: string, payload: { dispatch_id: string; force_resend?: boolean }) {
    return apiRequest<{
      detail: string;
      source_dispatch_id: string;
      dispatch: RoomCodeEmailDispatchApi;
      attempted: number;
      sent: number;
      failed: number;
      skipped: number;
    }>(`/tournaments/${id}/room-code-emails/resend/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  ongoing() {
    return apiRequest<Tournament[]>('/tournaments/live/', { method: 'GET' });
  },

  create(payload: Partial<Tournament>) {
    return apiRequest<Tournament>('/tournaments/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  update(id: string, payload: TournamentUpdatePayload) {
    return apiRequest<Tournament>(`/tournaments/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  remove(id: string) {
    return apiRequest<null>(`/tournaments/${id}/`, {
      method: 'DELETE',
    });
  },

  my() {
    return apiRequest<Tournament[]>('/tournaments/my/', { method: 'GET' });
  },

  templatePresets() {
    return apiRequest<TournamentTemplatePreset[]>('/tournament-templates/presets/', { method: 'GET' });
  },

  createTemplateFromPreset(payload: { preset_key: 'bgmi' | 'freefire' | 'cod_mobile'; tenant_id?: string | null; name?: string }) {
    return apiRequest<TournamentTemplate>('/tournament-templates/from-preset/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listTemplates(params?: { tenant_id?: string; game?: GameType | 'all'; include_inactive?: boolean }) {
    const searchParams = new URLSearchParams();
    if (params?.tenant_id) searchParams.set('tenant_id', params.tenant_id);
    if (params?.game && params.game !== 'all') searchParams.set('game', params.game);
    if (params?.include_inactive) searchParams.set('include_inactive', '1');
    const query = searchParams.toString();
    const payload = await apiRequest<TournamentTemplate[] | PaginatedResponse<TournamentTemplate>>(
      `/tournament-templates/${query ? `?${query}` : ''}`,
      { method: 'GET' },
    );
    return normalizeArrayResponse(payload);
  },

  createTemplate(payload: Partial<TournamentTemplate>) {
    return apiRequest<TournamentTemplate>('/tournament-templates/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTemplate(id: string, payload: Partial<TournamentTemplate>) {
    return apiRequest<TournamentTemplate>(`/tournament-templates/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  listSponsors(id: string) {
    return apiRequest<TournamentSponsorSlotRecord[]>(`/tournaments/${id}/sponsors/`, { method: 'GET' });
  },
  createSponsorSlot(id: string, payload: Partial<TournamentSponsorSlotRecord>) {
    return apiRequest<TournamentSponsorSlotRecord>(`/tournaments/${id}/sponsors/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateSponsorSlot(id: string, slotId: string, payload: Partial<TournamentSponsorSlotRecord>) {
    return apiRequest<TournamentSponsorSlotRecord>(`/tournaments/${id}/sponsors/${slotId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteSponsorSlot(id: string, slotId: string) {
    return apiRequest<null>(`/tournaments/${id}/sponsors/${slotId}/`, { method: 'DELETE' });
  },
  trackSponsorImpression(id: string, slotId: string, payload?: { referrer?: string }) {
    return apiRequest<{ tracked: boolean }>(`/tournaments/${id}/sponsors/${slotId}/impressions/`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }, false);
  },
  brandingKit(id: string) {
    return apiRequest<TournamentBrandingKitRecord>(`/tournaments/${id}/branding-kit/`, { method: 'GET' });
  },
  updateBrandingKit(id: string, payload: Partial<TournamentBrandingKitRecord>) {
    return apiRequest<TournamentBrandingKitRecord>(`/tournaments/${id}/branding-kit/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};

export const dashboardsApi = {
  siteSettings() {
    return apiRequest<PublicSiteSettings>('/dashboards/site-settings/', { method: 'GET' }, false);
  },
  player() {
    return apiRequest<PlayerDashboardData>('/dashboards/player/');
  },
  playerReputation() {
    return apiRequest<PlayerReputation>('/dashboards/player/reputation/');
  },
  playerTournaments() {
    return apiRequest<PlayerTournamentsData>('/dashboards/player/tournaments/');
  },
  createTournamentPaymentOrder(tournamentId: string, payload?: { promo_code?: string }) {
    return apiRequest<CashfreeOrderResponse>(`/dashboards/player/tournaments/${tournamentId}/payment-order/`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },
  markTournamentPaymentFailed(tournamentId: string, payload: { payment_transaction_id: string; reason?: string }) {
    return apiRequest<{ ok: boolean; updated: boolean }>(`/dashboards/player/tournaments/${tournamentId}/payment-fail/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  registerPlayerTournament(
    tournamentId: string,
    payload?:
      | {
          payment_method?: 'wallet' | 'cashfree' | 'free' | 'promo';
          payment_transaction_id?: string;
          cashfree_order_id?: string;
          promo_code?: string;
        }
      | undefined
  ) {
    return apiRequest<{
      detail: string;
      registration_id: string;
      approval_status: 'pending' | 'approved' | 'rejected';
      payment_status: 'pending' | 'paid' | 'refunded';
      payment_method?: 'wallet' | 'cashfree' | 'free' | 'promo';
      transaction_id: string | null;
      payment_reference: string | null;
      pricing?: {
        base_amount: number;
        fee_percent: number;
        fee_amount: number;
        total_amount: number;
      };
      promo?: PromoApplication | null;
      invoice_number?: string | null;
    }>(`/dashboards/player/tournaments/${tournamentId}/register/`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },
  playerTeams() {
    return apiRequest<PlayerTeamsData>('/dashboards/player/teams/');
  },
  searchTeams(query?: string) {
    const params = new URLSearchParams();
    if (query?.trim()) params.set('q', query.trim());
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<TeamSearchResponse>(`/dashboards/player/teams/search/${suffix}`);
  },
  requestToJoinTeam(teamId: string, payload?: { in_game_name?: string; message?: string }) {
    return apiRequest<{ detail: string; join_request: PlayerTeamJoinRequest }>(
      `/dashboards/player/teams/${teamId}/join-requests/`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    );
  },
  decideTeamJoinRequest(teamId: string, joinRequestId: string, payload: { action: 'accept' | 'reject'; review_note?: string }) {
    return apiRequest<{ detail: string; team?: PlayerTeam; join_request: PlayerTeamJoinRequest }>(
      `/dashboards/player/teams/${teamId}/join-requests/${joinRequestId}/decision/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  createPlayerTeam(payload: CreatePlayerTeamPayload) {
    return apiRequest<CreatePlayerTeamResponse>('/dashboards/player/teams/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updatePlayerTeam(teamId: string, payload: UpdatePlayerTeamPayload) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(`/dashboards/player/teams/${teamId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  searchPlayerTeammateCandidates(teamId: string, query: string) {
    const params = new URLSearchParams({ q: query }).toString();
    return apiRequest<{ results: PlayerTeammateCandidate[] }>(
      `/dashboards/player/teams/${teamId}/candidates/?${params}`
    );
  },
  sendPlayerTeamInvite(teamId: string, payload: AddPlayerTeamMemberPayload) {
    return apiRequest<SendPlayerTeamInviteResponse>(
      `/dashboards/player/teams/${teamId}/members/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  removePlayerTeamMember(teamId: string, memberId: string) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(
      `/dashboards/player/teams/${teamId}/members/${memberId}/`,
      {
        method: 'DELETE',
      }
    );
  },
  respondToPlayerTeamInvitation(invitationId: string, action: 'accept' | 'decline') {
    return apiRequest<{ detail: string; team?: PlayerTeam }>(
      `/dashboards/player/team-invitations/${invitationId}/respond/`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    );
  },
  leavePlayerTeam(teamId: string) {
    return apiRequest<{ detail: string; team_id: string }>(`/dashboards/player/teams/${teamId}/leave/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  transferPlayerTeamCaptain(teamId: string, teammateId: string) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(
      `/dashboards/player/teams/${teamId}/transfer-captain/`,
      {
        method: 'POST',
        body: JSON.stringify({ teammate_id: teammateId }),
      }
    );
  },
  playerWallet() {
    return apiRequest<PlayerWalletData>('/dashboards/player/wallet/');
  },
  requestWithdrawal(payload: WithdrawalRequestPayload) {
    return apiRequest<{
      detail: string;
      wallet_balance: number;
      winning_balance: number;
      withdrawal: PlayerWithdrawalRecord;
      risk_review?: PaymentRiskReviewRecord | null;
      withdrawal_limits: PlayerWithdrawalLimits;
    }>('/dashboards/player/wallet/withdrawals/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  playerWithdrawals() {
    return apiRequest<{
      withdrawal_limits: PlayerWithdrawalLimits;
      withdrawals: PlayerWithdrawalRecord[];
      kyc_mode: 'full' | 'phone_only';
      kyc_enabled: boolean;
      kyc_status: string;
      kyc_verified: boolean;
      kyc_required: boolean;
      phone_otp_supported?: boolean;
      phone_verification_required: boolean;
      withdrawal_otp_verification_enabled: boolean;
      phone_verified: boolean;
      phone_verification_session_id?: string | null;
      admin_upi: string | null;
    }>('/dashboards/player/wallet/withdrawals/');
  },
  // KYC API
  kycStatus() {
    return apiRequest<KYCStatusResponse>('/kyc/status/');
  },
  kycVerifyPAN(pan_number: string) {
    return apiRequest<{ detail: string; kyc: KYCProfile; next_step: string }>(
      '/kyc/verify/pan/', { method: 'POST', body: JSON.stringify({ pan_number }) }
    );
  },
  kycAadhaarOTPRequest(aadhaar_number: string) {
    return apiRequest<{ detail: string; ref_id: string; kyc: KYCProfile; next_step: string }>(
      '/kyc/verify/aadhaar/otp/request/', { method: 'POST', body: JSON.stringify({ aadhaar_number }) }
    );
  },
  kycAadhaarOTPVerify(otp: string) {
    return apiRequest<{ detail: string; kyc: KYCProfile; is_verified: boolean; can_withdraw: boolean }>(
      '/kyc/verify/aadhaar/otp/verify/', { method: 'POST', body: JSON.stringify({ otp }) }
    );
  },
  // Phone OTP (KYC-off withdrawal gate)
  phoneOTPRequest(phone_number: string) {
    return apiRequest<PhoneOTPRequestResponse>(
      '/kyc/phone/otp/request/', { method: 'POST', body: JSON.stringify({ phone_number }) }
    );
  },
  phoneOTPVerify(session_id: string, otp: string) {
    return apiRequest<PhoneOTPVerifyResponse>(
      '/kyc/phone/otp/verify/', { method: 'POST', body: JSON.stringify({ session_id, otp }) }
    );
  },
  phoneVerificationStatus() {
    return apiRequest<{ verified: boolean; session: PhoneVerificationSession | null }>('/kyc/phone/status/');
  },
  walletStatementUrl(format: 'csv' | 'pdf' = 'csv') {
    return buildApiUrl(`/dashboards/player/wallet/statement/?format=${format}`);
  },
  transactionInvoiceUrl(transactionId: string) {
    return buildApiUrl(`/dashboards/player/wallet/transactions/${transactionId}/invoice/`);
  },
  withdrawalReceiptUrl(withdrawalId: string) {
    return buildApiUrl(`/dashboards/player/wallet/withdrawals/${withdrawalId}/receipt/`);
  },
  createWalletTopupOrder(amount: number, promoCode?: string) {
    return apiRequest<CashfreeOrderResponse>('/dashboards/wallet/topup/create-order/', {
      method: 'POST',
      body: JSON.stringify({ amount, promo_code: promoCode || undefined }),
    });
  },
  verifyWalletTopup(payload: WalletTopupVerifyPayload) {
    return apiRequest<{ detail: string; wallet_balance: number; transaction_id: string; invoice_number?: string | null; promo?: PromoApplication | null }>(
      '/dashboards/wallet/topup/verify/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  markWalletTopupFailed(payload: { transaction_id: string; reason?: string }) {
    return apiRequest<{ ok: boolean; updated: boolean }>('/dashboards/wallet/topup/mark-failed/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  organizer(tenantId?: string) {
    if (!tenantId) {
      return apiRequest<OrganizerDashboardData>('/dashboards/organizer/');
    }
    const query = new URLSearchParams({ tenant: tenantId }).toString();
    return apiRequest<OrganizerDashboardData>(`/dashboards/organizer/?${query}`);
  },
  organizerFinance(organizerId?: string) {
    const query = new URLSearchParams();
    if (organizerId) query.set('organizer_id', organizerId);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<OrganizerFinanceData>(`/dashboards/organizer/finance/${suffix}`);
  },
  initiateOrganizerPayout(payload: { tournament_id: string; team_id: string; amount?: number; upi_id?: string }) {
    return apiRequest<{
      detail: string;
      transaction_id: string;
      organizer_ledger_transaction_id: string;
      status: 'pending' | 'success' | 'failed';
      risk_review?: PaymentRiskReviewRecord | null;
    }>(
      '/dashboards/organizer/payouts/initiate/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  updateOrganizerPayoutStatus(
    transactionId: string,
    payload: { status: 'success' | 'failed'; transfer_reference?: string; reason?: string }
  ) {
    return apiRequest<{ detail: string; status: 'pending' | 'success' | 'failed' }>(
      `/dashboards/organizer/payouts/${transactionId}/status/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  admin() {
    return apiRequest<AdminDashboardData>('/dashboards/admin/');
  },
  adminObservability() {
    return apiRequest<AdminObservabilitySnapshot>('/dashboards/admin/observability/');
  },
  adminTournaments(params?: { search?: string; status?: string; game?: string; mode?: string }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.status) query.set('status', params.status);
    if (params?.game) query.set('game', params.game);
    if (params?.mode) query.set('mode', params.mode);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminTournamentListResponse>(`/dashboards/admin/tournaments/${suffix}`);
  },
  adminTournamentDetail(tournamentId: string) {
    return apiRequest<AdminTournamentDetailResponse>(`/dashboards/admin/tournaments/${tournamentId}/`);
  },
  decideAdminTournamentRegistration(tournamentId: string, registrationId: string, approvalStatus: 'approved' | 'rejected') {
    return apiRequest<{
      detail: string;
      registration_id: string;
      approval_status: 'pending' | 'approved' | 'rejected';
      payment_status: 'pending' | 'paid' | 'refunded';
    }>(`/dashboards/admin/tournaments/${tournamentId}/registrations/${registrationId}/decision/`, {
      method: 'POST',
      body: JSON.stringify({ approval_status: approvalStatus }),
    });
  },
  async adminTenants() {
    const payload = await apiRequest<{ results: AdminTenantRecord[] }>('/dashboards/admin/tenants/');
    return payload.results;
  },
  async adminOrganizers() {
    const payload = await apiRequest<{ results: AdminOrganizerOption[] }>('/dashboards/admin/organizers/');
    return payload.results;
  },
  createAdminTenant(payload: CreateAdminTenantPayload) {
    return apiRequest<AdminTenantRecord>('/dashboards/admin/tenants/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async organizerTenants() {
    const payload = await apiRequest<{ results: OrganizerTenantRecord[] }>('/dashboards/organizer/tenants/');
    return payload.results;
  },
  updateOrganizerTenant(tenantId: string, payload: UpdateOrganizerTenantPayload) {
    return apiRequest<OrganizerTenantRecord>(`/dashboards/organizer/tenants/${tenantId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  adminUsers(params?: { search?: string; role?: string; status?: string; verification?: string }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.role) query.set('role', params.role);
    if (params?.status) query.set('status', params.status);
    if (params?.verification) query.set('verification', params.verification);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminUsersResponse>(`/dashboards/admin/users/${suffix}`);
  },
  createAdminUser(payload: AdminUserMutationPayload & { username: string; email: string; password: string }) {
    return apiRequest<{ detail: string; user: AdminUserRecord }>('/dashboards/admin/users/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  adminUserDetail(userId: string) {
    return apiRequest<AdminUserDetailResponse>(`/dashboards/admin/users/${userId}/`);
  },
  updateAdminUser(userId: string, payload: AdminUserMutationPayload) {
    return apiRequest<{ detail: string; user: AdminUserRecord }>(`/dashboards/admin/users/${userId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteAdminUser(userId: string) {
    return apiRequest<null>(`/dashboards/admin/users/${userId}/`, {
      method: 'DELETE',
    });
  },
  setAdminUserActive(userId: string, isActive: boolean) {
    return apiRequest<{ detail: string; user: AdminUserRecord }>(`/dashboards/admin/users/${userId}/deactivate/`, {
      method: 'POST',
      body: JSON.stringify({ is_active: isActive }),
    });
  },
  updateAdminUserCaptain(userId: string, isCaptain: boolean) {
    return apiRequest<AdminCaptainAssignmentResponse>(`/dashboards/admin/users/${userId}/captain/`, {
      method: 'POST',
      body: JSON.stringify({ is_captain: isCaptain }),
    });
  },
  adminFinance(params?: { status?: string; type?: string; q?: string; date_from?: string; date_to?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.type) query.set('type', params.type);
    if (params?.q) query.set('q', params.q);
    if (params?.date_from) query.set('date_from', params.date_from);
    if (params?.date_to) query.set('date_to', params.date_to);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminFinanceData>(`/dashboards/admin/finance/${suffix}`);
  },
  reconcileAdminFinanceTransaction(transactionId: string, payload: { status: 'success' | 'failed'; note?: string }) {
    return apiRequest<{ detail: string; transaction: AdminFinanceTransactionRecord }>(
      `/dashboards/admin/finance/${transactionId}/reconcile/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  adminWithdrawals(params?: { status?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminWithdrawalData>(`/dashboards/admin/withdrawals/${suffix}`);
  },
  adminPaymentRiskQueue(params?: { status?: string; risk_type?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.risk_type) query.set('risk_type', params.risk_type);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminPaymentRiskQueueData>(`/dashboards/admin/risk-reviews/${suffix}`);
  },
  decideAdminPaymentRiskReview(
    riskReviewId: string,
    payload: { decision: 'approved' | 'rejected'; note?: string },
  ) {
    return apiRequest<{ detail: string; risk_review: PaymentRiskReviewRecord }>(
      `/dashboards/admin/risk-reviews/${riskReviewId}/decision/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  adminActionWithdrawal(
    withdrawalId: string,
    payload: { status: 'approved' | 'rejected'; payout_reference?: string; reason?: string }
  ) {
    return apiRequest<{ detail: string; withdrawal: AdminWithdrawalRecord }>(
      `/dashboards/admin/withdrawals/${withdrawalId}/action/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  adminSettings() {
    return apiRequest<AdminPlatformSettings>('/dashboards/admin/settings/');
  },
  async adminPromoCodes(params?: { status?: string; campaign_type?: string; q?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.campaign_type) query.set('campaign_type', params.campaign_type);
    if (params?.q) query.set('q', params.q);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: AdminPromoCode[] }>(`/dashboards/admin/promo-codes/${suffix}`);
    return payload.results;
  },
  createAdminPromoCode(payload: AdminPromoCodePayload) {
    return apiRequest<AdminPromoCode>('/dashboards/admin/promo-codes/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAdminPromoCode(promoId: string, payload: Partial<AdminPromoCodePayload>) {
    return apiRequest<AdminPromoCode>(`/dashboards/admin/promo-codes/${promoId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteAdminPromoCode(promoId: string) {
    return apiRequest<{ detail?: string } | null>(`/dashboards/admin/promo-codes/${promoId}/`, {
      method: 'DELETE',
    });
  },
  async adminPromoRedemptions(params?: { promo_id?: string }) {
    const query = new URLSearchParams();
    if (params?.promo_id) query.set('promo_id', params.promo_id);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: AdminPromoRedemption[] }>(`/dashboards/admin/promo-redemptions/${suffix}`);
    return payload.results;
  },
  updateAdminSettings(payload: Partial<AdminPlatformSettings>) {
    return apiRequest<AdminPlatformSettings>('/dashboards/admin/settings/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  notificationDispatchHistory(params?: {
    status?: 'all' | 'sent' | 'partial' | 'failed';
    notification_type?:
      | 'all'
      | 'tournament_update'
      | 'payment_update'
      | 'withdrawal_update'
      | 'referral_reward'
      | 'general_announcement'
      | 'promotional_offer'
      | 'account_alert';
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.notification_type) query.set('notification_type', params.notification_type);
    if (params?.limit) query.set('limit', String(params.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<{ results: AdminNotificationDispatchRecord[] }>(`/dashboards/admin/notifications/dispatches/${suffix}`);
  },
  sendAdminNotificationDispatch(payload: AdminNotificationDispatchPayload) {
    return apiRequest<{ detail: string; dispatch: AdminNotificationDispatchRecord }>('/dashboards/admin/notifications/dispatches/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  promotionalEmailPreview(payload: PromotionalEmailRequestPayload) {
    return apiRequest<PromotionalEmailPreviewResponse>('/dashboards/admin/promotional-emails/preview/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  promotionalEmailHistory(params?: { status?: 'all' | 'sent' | 'partial' | 'failed'; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.limit) query.set('limit', String(params.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<{ results: PromotionalEmailCampaignRecord[] }>(`/dashboards/admin/promotional-emails/${suffix}`);
  },
  sendPromotionalEmails(payload: PromotionalEmailRequestPayload) {
    return apiRequest<{ detail: string; campaign: PromotionalEmailCampaignRecord }>('/dashboards/admin/promotional-emails/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  resendFailedPromotionalEmails(campaignId: string) {
    return apiRequest<{
      detail: string;
      campaign: PromotionalEmailCampaignRecord;
      resend_summary: { sent: number; failed: number };
    }>(`/dashboards/admin/promotional-emails/${campaignId}/resend-failed/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};

export const newsApi = {
  async list(params?: { limit?: number; q?: string; category?: string; content_type?: string; tag?: string }) {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.q) query.set('q', params.q);
    if (params?.category) query.set('category', params.category);
    if (params?.content_type) query.set('content_type', params.content_type);
    if (params?.tag) query.set('tag', params.tag);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: NewsPost[] }>(`/news/${suffix}`, { method: 'GET' }, false);
    return payload.results;
  },

  taxonomy() {
    return apiRequest<NewsTaxonomy>('/news/taxonomy/', { method: 'GET' }, false);
  },

  detail(slug: string) {
    return apiRequest<NewsPost>(`/news/${slug}/`, { method: 'GET' }, false);
  },

  async adminList(params?: { q?: string; category?: string; content_type?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.set('q', params.q);
    if (params?.category) query.set('category', params.category);
    if (params?.content_type) query.set('content_type', params.content_type);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: NewsPost[] }>(`/news/admin/${suffix}`);
    return payload.results;
  },

  adminCreate(payload: NewsPostPayload) {
    return apiRequest<NewsPost>('/news/admin/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  adminUpdate(id: string, payload: Partial<NewsPostPayload>) {
    return apiRequest<NewsPost>(`/news/admin/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  adminDelete(id: string) {
    return apiRequest<null>(`/news/admin/${id}/`, {
      method: 'DELETE',
    });
  },
};

export const referralsApi = {
  overview() {
    return apiRequest<ReferralsOverview>('/referrals/overview/');
  },

  progress() {
    return apiRequest<ReferralProgressResponse>('/referrals/progress/');
  },

  invites() {
    return apiRequest<ReferralInviteHistoryResponse>('/referrals/invites/');
  },

  rewards() {
    return apiRequest<ReferralRewardHistoryResponse>('/referrals/rewards/');
  },

  seasonPass() {
    return apiRequest<{ tiers: SeasonPassTierWithClaim[] }>('/referrals/season-pass/');
  },

  claimTier(tierId: string) {
    return apiRequest<{ ok: boolean; error?: string }>('/referrals/season-pass/claim/', {
      method: 'POST',
      body: JSON.stringify({ tier_id: tierId }),
    });
  },
};

export const achievementsApi = {
  overview() {
    return apiRequest<AchievementsOverview>('/achievements/overview/');
  },

  checkIn() {
    return apiRequest<{ checked_in: boolean; overview: AchievementsOverview }>('/achievements/check-in/', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  claim(code: string) {
    return apiRequest<{
      claimed: boolean;
      already_claimed: boolean;
      achievement: AchievementRecord;
      overview: AchievementsOverview;
    }>('/achievements/claim/', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },
};

export const notificationsApi = {
  list(limit = 20) {
    return apiRequest<NotificationsResponse>(`/notifications/?limit=${limit}`);
  },

  markRead(notificationId: string) {
    return apiRequest<{ ok: boolean; updated?: number }>('/notifications/mark-read/', {
      method: 'POST',
      body: JSON.stringify({ notification_id: notificationId }),
    });
  },

  markAllRead() {
    return apiRequest<{ ok: boolean; updated?: number }>('/notifications/mark-read/', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  pushConfig() {
    return apiRequest<PushNotificationConfig>('/push-notifications/config/');
  },

  subscribePush(payload: BrowserPushSubscriptionPayload) {
    return apiRequest<{ ok: boolean; subscription: { id: string; endpoint: string; is_active: boolean } }>(
      '/push-notifications/subscribe/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  unsubscribePush(endpoint?: string) {
    return apiRequest<{ ok: boolean; updated: number }>('/push-notifications/unsubscribe/', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    });
  },

  testPush() {
    return apiRequest<{ ok: boolean; notification_id: string }>('/push-notifications/test/', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};

export const uploadsApi = {
  uploadImage(file: File, options?: { folder?: string }) {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.folder) {
      formData.append('folder', options.folder);
    }
    return apiRequest<ImageUploadResponse>('/uploads/image/', {
      method: 'POST',
      body: formData,
    });
  },
};

export const supportApi = {
  contactUs(payload: ContactSubmissionPayload) {
    return apiRequest<ContactSubmissionResponse>(
      '/support/contact/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  listTickets(params?: {
    status?: SupportTicketStatus | 'all';
    category?: SupportTicketCategory | 'all';
    search?: string;
    player?: string;
    ordering?: 'created_at' | '-created_at' | 'updated_at' | '-updated_at' | 'user__username' | '-user__username';
  }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.search) query.set('search', params.search);
    if (params?.player) query.set('player', params.player);
    if (params?.ordering) query.set('ordering', params.ordering);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<{ results: SupportTicketSummary[] }>(`/support/tickets/${suffix}`).then((payload) => payload.results);
  },

  createTicket(payload: SupportTicketCreatePayload) {
    return apiRequest<SupportTicketDetail>('/support/tickets/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  ticketDetail(ticketId: string) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/`);
  },

  addMessage(ticketId: string, payload: SupportTicketMessagePayload) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/messages/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  reopenTicket(ticketId: string, message?: string) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/reopen/`, {
      method: 'POST',
      body: JSON.stringify({ message: message ?? '' }),
    });
  },

  manageTicket(ticketId: string, payload: SupportTicketManagePayload) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/manage/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  uploadAttachment(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<SupportAttachmentUploadResponse>('/support/attachments/upload/', {
      method: 'POST',
      body: formData,
    });
  },
};
