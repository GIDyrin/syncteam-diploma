/**
 * Зеркало pydantic-схем backend'а.
 * Если бэкенд меняет схемы — правим здесь.
 */

// ===== Auth =====

export interface AccessTokenOnly {
  access_token: string;
  token_type: 'bearer';
  expires_in: number; // секунд
}

export interface UserCreate {
  login: string;
  email: string;
  name?: string | null;
  password: string;
}

export interface UserOut {
  id: string;
  login: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  created_at: string; // ISO
}

export interface UserPublic {
  id: string;
  login: string;
  name: string | null;
  avatar_url: string | null;
}

export interface UserUpdate {
  login?: string;
  email?: string;
  name?: string | null;
  current_password?: string;
  new_password?: string;
}

// ===== Groups =====

export interface GroupCreate {
  name: string;
  description?: string | null;
}

export interface GroupUpdate {
  name?: string | null;
  description?: string | null;
}

export interface GroupOut {
  id: string;
  name: string;
  description: string | null;
  owner_id: string;
  created_at: string; // ISO
}

export interface GroupMemberOut {
  user: UserPublic;
  joined_at: string;
  is_owner: boolean;
}

export interface GroupTransferOwnership {
  new_owner_id: string;
}

// ===== Invitations =====

export type InvitationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'revoked'
  | 'expired';

export interface InvitationCreate {
  email: string;
  expires_in_days?: number;
}

export interface InvitationOut {
  id: string;
  group_id: string;
  email: string;
  token: string;
  status: InvitationStatus;
  expires_at: string;
  created_at: string;
  responded_at: string | null;
}

export interface InvitationPublic {
  group_id: string;
  group_name: string;
  email: string;
  status: InvitationStatus;
  expires_at: string;
  is_expired: boolean;
}

// ===== Tasks / Workflow =====

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface StatusOut {
  id: string;
  group_id: string;
  name: string;
  order: number;
  color: string | null; // #RRGGBB или #RRGGBBAA
  is_initial: boolean;
  is_terminal: boolean;
}

export interface StatusCreate {
  name: string;
  order?: number;
  color?: string | null;
  is_initial?: boolean;
  is_terminal?: boolean;
}

export interface StatusUpdate {
  name?: string | null;
  order?: number | null;
  color?: string | null;
  is_initial?: boolean | null;
  is_terminal?: boolean | null;
}

export interface TransitionOut {
  id: string;
  from_status_id: string;
  to_status_id: string;
}

export interface TransitionCreate {
  from_status_id: string;
  to_status_id: string;
}

export interface WorkflowOut {
  group_id: string;
  statuses: StatusOut[];
  transitions: TransitionOut[];
}

export interface TagOut {
  id: string;
  group_id: string;
  name: string;
  color: string | null;
}

export interface TagCreate {
  name: string;
  color?: string;
}

export interface TagUpdate {
  name?: string | null;
  color?: string | null;
}

/**
 * Ответ от GET /api/v1/tasks/counters?group_id=...
 *
 * Если у задачи нет ни комментариев, ни вложений — её просто не будет
 * в ответе (бэк не шлёт нули, чтобы экономить трафик). Поэтому
 * `counters[taskId]` может быть undefined → интерпретируем как 0/0.
 */
export type TaskCounters = Record<
  string,
  { comments_count?: number; attachments_count?: number }
>;

export interface TaskOut {
  id: string;
  group_id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  deadline: string | null; // ISO
  author_id: string;
  assignee_ids: string[];
  status: StatusOut | null;
  tags: TagOut[];
  created_at: string;
  updated_at: string;
}

export interface TaskCreate {
  group_id: string;
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  deadline?: string | null;
  status_id?: string | null;
  assignee_ids?: string[];
  tag_ids?: string[];
}

export interface TaskUpdate {
  title?: string | null;
  description?: string | null;
  priority?: TaskPriority | null;
  deadline?: string | null;
  assignee_ids?: string[] | null;
  tag_ids?: string[] | null;
}

// ===== Calendar / Events =====

export type RsvpStatus = 'pending' | 'accepted' | 'declined' | 'maybe';

export interface EventInvitationOut {
  user_id: string;
  response_status: RsvpStatus;
  responded_at: string | null;
  invited_at: string;
}

export interface EventOut {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  group_id: string;
  creator_id: string;
  task_id: string | null;
  invitations: EventInvitationOut[];
  created_at: string;
  updated_at: string;
}

export interface EventCreate {
  group_id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  start_time: string;
  end_time: string;
  invitee_ids?: string[];
}

/**
 * Прецедент A8: создание события из задачи. Title/description бэк
 * скопирует из задачи; здесь даём только то, что относится к встрече.
 *
 * - end_time опциональный — если не задан, бэк ставит +1 час от start_time.
 * - invitee_ids опциональный — если null, бэк подставит assignee_ids задачи.
 */
export interface EventFromTask {
  task_id: string;
  start_time: string;
  end_time?: string | null;
  location?: string | null;
  invitee_ids?: string[] | null;
}

export interface EventUpdate {
  title?: string | null;
  description?: string | null;
  location?: string | null;
  start_time?: string | null;
  end_time?: string | null;
}

export interface EventConflict {
  event_id: string;
  title: string;
  start_time: string;
  end_time: string;
}

export interface UserAvailability {
  user_id: string;
  is_available: boolean;
  conflicts: EventConflict[];
}

export interface AvailabilitySlot {
  from: string;
  to: string;
  users: UserAvailability[];
}

// ===== Comments =====

export interface CommentOut {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface CommentCreate {
  body: string;
}

// ===== Attachments =====

export interface AttachmentOut {
  id: string;
  task_id: string;
  uploader_id: string;
  filename: string;        // оригинальное имя для отображения
  content_type: string;
  size_bytes: number;
  download_url: string;    // относительный путь от gateway'я
  created_at: string;
}

export type NotificationType =
  | 'invitation.created'
  | 'group.member_added'
  | 'group.ownership_transferred'
  | 'task.created'
  | 'task.status_changed'
  | 'task.deleted'
  | 'event.invited'
  | 'event.deleted'
  | 'event.rsvp_changed';

export interface NotificationOut {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read: boolean;
  created_at: string;
}

export interface UnreadCount {
  unread: number;
}

// ===== Стандартный FastAPI error response =====

export interface ApiError {
  detail: string | Array<{ loc: string[]; msg: string; type: string }>;
}
