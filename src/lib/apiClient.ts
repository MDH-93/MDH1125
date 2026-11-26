import {
  localCreateMemberWithPii,
  localCreateOrganization,
  localDecryptMemberGenders,
  localDecryptMemberPii,
  localDeleteMemberRecord,
  localDeleteStaffProfile,
  localFetchMaskedMemberPii,
  localFetchSession,
  localFetchWorkspace,
  localManageSessionPin,
  localSaveAllowanceSettlement,
  localSaveMeetingNotice,
  localSeedDajeongWorkspace,
  localSwitchSessionRole,
  localUpdateMemberStatusOrTerm,
  localUpdateStaffProfile,
  localUpsertStaffRole,
} from './localFallbackStore';
import type {
  AllowanceSettlement,
  DecryptedMemberPii,
  MaskedMemberPii,
  MeetingNotice,
  Member,
  NoticeType,
  OrgCategory,
  Organization,
  RbacRole,
  SessionInfo,
  StaffProfile,
  WorkspacePayload,
} from '../types/domain';

type BackendMode = 'unknown' | 'server' | 'local';
let backendMode: BackendMode = 'unknown';

async function detectAndFetchServerSession(): Promise<SessionInfo> {
  if (backendMode === 'local') {
    return localFetchSession();
  }

  try {
    const res = await fetch('/api/session', {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as Partial<SessionInfo>;
      if (data && typeof data.uid === 'string' && typeof data.role === 'string') {
        backendMode = 'server';
        return data as SessionInfo;
      }
    }
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      backendMode = 'local';
      return localFetchSession();
    }
    let message = `세션 확인 중 오류가 발생했습니다 (${res.status})`;
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  } catch (err) {
    if (backendMode === 'unknown') {
      backendMode = 'local';
      return localFetchSession();
    }
    throw err;
  }
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `요청 처리 중 오류가 발생했습니다 (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

async function withBackend<T>(serverFn: () => Promise<T>, localFn: () => Promise<T>): Promise<T> {
  if (backendMode === 'unknown') {
    await detectAndFetchServerSession();
  }
  if (backendMode === 'local') {
    return localFn();
  }
  return serverFn();
}

export function fetchSession(): Promise<SessionInfo> {
  return detectAndFetchServerSession();
}

export function switchSessionRole(role: RbacRole): Promise<SessionInfo> {
  return withBackend(
    () =>
      apiRequest<SessionInfo>('/api/session/role', {
        method: 'POST',
        body: JSON.stringify({ role }),
      }),
    () => localSwitchSessionRole(role),
  );
}

export function manageSessionPin(
  action: 'set' | 'lock' | 'unlock' | 'disable',
  pin?: string,
): Promise<{ locked: boolean; pinEnabled: boolean }> {
  return withBackend(
    () =>
      apiRequest<{ locked: boolean; pinEnabled: boolean }>('/api/session/pin', {
        method: 'POST',
        body: JSON.stringify({ action, pin }),
      }),
    () => localManageSessionPin(action, pin),
  );
}

export function fetchWorkspace(): Promise<WorkspacePayload> {
  return withBackend(
    () => apiRequest<WorkspacePayload>('/api/workspace'),
    () => localFetchWorkspace(),
  );
}

export function seedDajeongWorkspace(): Promise<{ ok: boolean }> {
  return withBackend(
    () => apiRequest<{ ok: boolean }>('/api/seed', { method: 'POST' }),
    () => localSeedDajeongWorkspace(),
  );
}

export function createOrganization(input: {
  name: string;
  category: OrgCategory;
  chairName: string;
  meetingCycle: string;
  description: string;
}): Promise<Organization> {
  return withBackend(
    () =>
      apiRequest<Organization>('/api/organizations', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    () => localCreateOrganization(input),
  );
}

export function createMemberWithPii(input: {
  orgId: string;
  name: string;
  roleTitle: string;
  zoneCode: string;
  initialAppointedDate: string;
  termStart: string;
  termEnd: string;
  note: string;
  phone: string;
  address: string;
  bankName: string;
  bankAccount: string;
  birthDate: string;
  gender: string;
}): Promise<Member> {
  return withBackend(
    () =>
      apiRequest<Member>('/api/members', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    () => localCreateMemberWithPii(input),
  );
}

export function updateMemberStatusOrTerm(
  memberId: string,
  patch: Partial<
    Pick<Member, 'initialAppointedDate' | 'termStart' | 'termEnd' | 'status' | 'alertSent30d' | 'note'>
  >,
): Promise<Member> {
  return withBackend(
    () =>
      apiRequest<Member>(`/api/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    () => localUpdateMemberStatusOrTerm(memberId, patch),
  );
}

export function deleteMemberRecord(memberId: string): Promise<{ ok: boolean }> {
  return withBackend(
    () =>
      apiRequest<{ ok: boolean }>(`/api/members/${memberId}`, {
        method: 'DELETE',
      }),
    () => localDeleteMemberRecord(memberId),
  );
}

export function fetchMaskedMemberPii(
  memberId: string,
): Promise<{ masked: MaskedMemberPii | null }> {
  return withBackend(
    () => apiRequest<{ masked: MaskedMemberPii | null }>(`/api/members/${memberId}/pii`),
    () => localFetchMaskedMemberPii(memberId),
  );
}

export function decryptMemberPii(
  memberId: string,
): Promise<{ decrypted: DecryptedMemberPii }> {
  return withBackend(
    () =>
      apiRequest<{ decrypted: DecryptedMemberPii }>(`/api/members/${memberId}/pii/decrypt`, {
        method: 'POST',
      }),
    () => localDecryptMemberPii(memberId),
  );
}

export function decryptMemberGenders(): Promise<{ genders: Record<string, string> }> {
  return withBackend(
    () =>
      apiRequest<{ genders: Record<string, string> }>('/api/members/pii/decrypt-gender', {
        method: 'POST',
      }),
    () => localDecryptMemberGenders(),
  );
}

export function saveAllowanceSettlement(input: {
  orgId: string;
  month: string;
  meetingCounts: Record<string, number>;
  paymentMonths?: Record<string, string>;
}): Promise<AllowanceSettlement> {
  return withBackend(
    () =>
      apiRequest<AllowanceSettlement>('/api/settlements', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    () => localSaveAllowanceSettlement(input),
  );
}

export function saveMeetingNotice(input: {
  orgId: string;
  noticeType: NoticeType;
  docNumber?: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  officialDocText: string;
  smsText: string;
}): Promise<MeetingNotice> {
  return withBackend(
    () =>
      apiRequest<MeetingNotice>('/api/meetings', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    () => localSaveMeetingNotice(input),
  );
}

export function upsertStaffRole(input: {
  phone: string;
  displayName: string;
  department: string;
  role: RbacRole;
}): Promise<{ ok: boolean }> {
  return withBackend(
    () =>
      apiRequest<{ ok: boolean }>('/api/staff', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    () => localUpsertStaffRole(input),
  );
}

export function updateStaffProfile(
  uid: string,
  input: {
    phone: string;
    displayName: string;
    department: string;
    role: RbacRole;
  },
): Promise<StaffProfile> {
  return withBackend(
    () =>
      apiRequest<StaffProfile>(`/api/staff/${uid}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    () => localUpdateStaffProfile(uid, input),
  );
}

export function deleteStaffProfile(uid: string): Promise<{ ok: boolean }> {
  return withBackend(
    () =>
      apiRequest<{ ok: boolean }>(`/api/staff/${uid}`, {
        method: 'DELETE',
      }),
    () => localDeleteStaffProfile(uid),
  );
}
