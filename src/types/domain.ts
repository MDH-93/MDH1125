export type OrgCategory =
  | '통장협의회'
  | '주민자치회'
  | '지역사회보장협의체'
  | '새마을협의회'
  | '새마을부녀회'
  | '바르게살기위원회'
  | '체육회'
  | '자율방재단'
  | '기타직능단체';

export type AllowanceType = 'TONGJANG' | 'MEETING_ONLY' | 'NONE';

export type MemberStatus = 'active' | 'dismissed' | 'expired';

export type RbacRole = 'admin' | 'staff' | 'viewer';

export type NoticeType = '정기회의' | '임시회의' | '지역행사' | '임기만료안내';

export type NavSection =
  | 'overview'
  | 'roster'
  | 'alerts'
  | 'allowance'
  | 'notices'
  | 'security';

export const ORG_CATEGORIES: OrgCategory[] = [
  '통장협의회',
  '주민자치회',
  '지역사회보장협의체',
  '새마을협의회',
  '새마을부녀회',
  '바르게살기위원회',
  '체육회',
  '자율방재단',
  '기타직능단체',
];

export interface SessionInfo {
  uid: string;
  displayName: string;
  department: string;
  role: RbacRole;
  pinEnabled: boolean;
  locked: boolean;
}

export interface Organization {
  id: string;
  name: string;
  category: OrgCategory;
  allowanceType: AllowanceType;
  chairName: string;
  meetingCycle: string;
  description: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Member {
  id: string;
  orgId: string;
  orgName: string;
  orgCategory: OrgCategory | string;
  name: string;
  roleTitle: string;
  zoneCode: string;
  initialAppointedDate: string;
  termStart: string;
  termEnd: string;
  status: MemberStatus;
  dedupKey: string;
  alertSent30d: boolean;
  note: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MaskedMemberPii {
  phoneMasked: string;
  addressMasked: string;
  bankName: string;
  bankAccountMasked: string;
  birthDateMasked: string;
  genderMasked: string;
}

export interface DecryptedMemberPii {
  phone: string;
  address: string;
  bankName: string;
  bankAccount: string;
  birthDate: string;
  gender: string;
}

export interface SettlementItem {
  memberId: string;
  memberName: string;
  roleTitle: string;
  paymentMonth: string;
  activeDays: number;
  totalDaysInMonth: number;
  baseAllowance: number;
  meetingCount: number;
  meetingAllowance: number;
  totalAllowance: number;
}

export interface AllowanceSettlement {
  id: string;
  month: string;
  orgId: string;
  orgName: string;
  allowanceType: 'TONGJANG' | 'MEETING_ONLY';
  totalAmount: number;
  memberCount: number;
  status: 'draft' | 'confirmed';
  items: SettlementItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface MeetingNotice {
  id: string;
  orgId: string;
  orgName: string;
  noticeType: NoticeType;
  docNumber?: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  officialDocText: string;
  smsText: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffProfile {
  uid: string;
  phone: string;
  displayName: string;
  department: string;
  role: RbacRole;
  approved: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  actorName: string;
  actorRole: RbacRole;
  action: string;
  targetSummary: string;
  createdAt?: string;
}

export interface WorkspacePayload {
  organizations: Organization[];
  members: Member[];
  settlements: AllowanceSettlement[];
  meetings: MeetingNotice[];
  staffProfiles: StaffProfile[];
  auditLogs: AuditLog[];
}
