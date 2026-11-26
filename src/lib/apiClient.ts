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

export function fetchSession(): Promise<SessionInfo> {
  return apiRequest<SessionInfo>('/api/session');
}

export function switchSessionRole(role: RbacRole): Promise<SessionInfo> {
  return apiRequest<SessionInfo>('/api/session/role', {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
}

export function manageSessionPin(
  action: 'set' | 'lock' | 'unlock' | 'disable',
  pin?: string,
): Promise<{ locked: boolean; pinEnabled: boolean }> {
  return apiRequest<{ locked: boolean; pinEnabled: boolean }>('/api/session/pin', {
    method: 'POST',
    body: JSON.stringify({ action, pin }),
  });
}

export function fetchWorkspace(): Promise<WorkspacePayload> {
  return apiRequest<WorkspacePayload>('/api/workspace');
}

export function seedDajeongWorkspace(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/seed', { method: 'POST' });
}

export function createOrganization(input: {
  name: string;
  category: OrgCategory;
  chairName: string;
  meetingCycle: string;
  description: string;
}): Promise<Organization> {
  return apiRequest<Organization>('/api/organizations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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
  return apiRequest<Member>('/api/members', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateMemberStatusOrTerm(
  memberId: string,
  patch: Partial<
    Pick<Member, 'initialAppointedDate' | 'termStart' | 'termEnd' | 'status' | 'alertSent30d' | 'note'>
  >,
): Promise<Member> {
  return apiRequest<Member>(`/api/members/${memberId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteMemberRecord(memberId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/members/${memberId}`, {
    method: 'DELETE',
  });
}

export function fetchMaskedMemberPii(
  memberId: string,
): Promise<{ masked: MaskedMemberPii | null }> {
  return apiRequest<{ masked: MaskedMemberPii | null }>(`/api/members/${memberId}/pii`);
}

export function decryptMemberPii(
  memberId: string,
): Promise<{ decrypted: DecryptedMemberPii }> {
  return apiRequest<{ decrypted: DecryptedMemberPii }>(
    `/api/members/${memberId}/pii/decrypt`,
    { method: 'POST' },
  );
}

export function decryptMemberGenders(): Promise<{ genders: Record<string, string> }> {
  return apiRequest<{ genders: Record<string, string> }>('/api/members/pii/decrypt-gender', {
    method: 'POST',
  });
}

export function saveAllowanceSettlement(input: {
  orgId: string;
  month: string;
  meetingCounts: Record<string, number>;
  paymentMonths?: Record<string, string>;
}): Promise<AllowanceSettlement> {
  return apiRequest<AllowanceSettlement>('/api/settlements', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function saveMeetingNotice(input: {
  orgId: string;
  noticeType: NoticeType;
  docNumber: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  officialDocText: string;
  smsText: string;
}): Promise<MeetingNotice> {
  return apiRequest<MeetingNotice>('/api/meetings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function upsertStaffRole(input: {
  phone: string;
  displayName: string;
  department: string;
  role: RbacRole;
}): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/staff', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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
  return apiRequest<StaffProfile>(`/api/staff/${uid}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteStaffProfile(uid: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/staff/${uid}`, {
    method: 'DELETE',
  });
}
