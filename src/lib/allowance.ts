import type { AllowanceType, Member, OrgCategory, SettlementItem } from '../types/domain';

export const TONGJANG_BASE_MONTHLY = 400000;
export const TONGJANG_MEETING_RATE = 20000;
export const TONGJANG_MAX_MEETINGS = 2;
export const COMMITTEE_MEETING_RATE = 70000;

export function formatKRW(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${safe.toLocaleString('ko-KR')}원`;
}

export function getAllowanceTypeForCategory(category: OrgCategory): AllowanceType {
  if (category === '통장협의회') return 'TONGJANG';
  if (category === '주민자치회' || category === '지역사회보장협의체') return 'MEETING_ONLY';
  return 'NONE';
}

export function isAllowanceEligible(allowanceType: AllowanceType): boolean {
  return allowanceType === 'TONGJANG' || allowanceType === 'MEETING_ONLY';
}

export function getAllowancePolicySummary(allowanceType: AllowanceType): string {
  if (allowanceType === 'TONGJANG') {
    return '기본수당 월 400,000원(임기 일할계산·10원 미만 절사) + 회의수당 20,000원(월 최대 2회)';
  }
  if (allowanceType === 'MEETING_ONLY') {
    return '기본수당 없음 · 회의수당 회당 70,000원 지급';
  }
  return '수당 지급 비대상 직능단체';
}

export function getDaysInMonth(yearMonth: string): number {
  const [yearStr, monthStr] = yearMonth.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return 30;
  return new Date(year, month, 0).getDate();
}

export function calculateActiveDaysInMonth(
  termStart: string,
  termEnd: string,
  yearMonth: string,
  status: Member['status'],
): { activeDays: number; totalDaysInMonth: number } {
  const totalDaysInMonth = getDaysInMonth(yearMonth);
  if (status === 'dismissed') {
    // If dismissed, only count up to termEnd if termEnd is in this month
    // Still compute overlap cleanly so mid-month dismissal proration is accurate
  }
  const monthStart = new Date(`${yearMonth}-01T00:00:00`);
  const monthEnd = new Date(
    `${yearMonth}-${String(totalDaysInMonth).padStart(2, '0')}T00:00:00`,
  );

  const start = new Date(`${termStart}T00:00:00`);
  const end = new Date(`${termEnd}T00:00:00`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { activeDays: 0, totalDaysInMonth };
  }

  const effectiveStart = start > monthStart ? start : monthStart;
  const effectiveEnd = end < monthEnd ? end : monthEnd;

  if (effectiveEnd < effectiveStart) {
    return { activeDays: 0, totalDaysInMonth };
  }

  const diffDays =
    Math.round((effectiveEnd.getTime() - effectiveStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return {
    activeDays: Math.max(0, Math.min(totalDaysInMonth, diffDays)),
    totalDaysInMonth,
  };
}

/**
 * 10원 미만 절사 (예: 129,032원 -> 129,030원)
 */
export function truncateUnderTenWon(rawAmount: number): number {
  if (rawAmount <= 0) return 0;
  return Math.floor(rawAmount / 10) * 10;
}

export function calculateMemberAllowance(
  member: Member,
  allowanceType: AllowanceType,
  yearMonth: string,
  rawMeetingCount: number,
  paymentMonth?: string,
): SettlementItem {
  const { activeDays, totalDaysInMonth } = calculateActiveDaysInMonth(
    member.termStart,
    member.termEnd,
    yearMonth,
    member.status,
  );

  const cleanMeetings = Math.max(0, Math.floor(rawMeetingCount));
  const resolvedPaymentMonth =
    paymentMonth && /^\d{4}-\d{2}$/.test(paymentMonth) ? paymentMonth : yearMonth;

  if (allowanceType === 'TONGJANG') {
    const rawBase =
      activeDays > 0 ? TONGJANG_BASE_MONTHLY * (activeDays / totalDaysInMonth) : 0;
    const baseAllowance = truncateUnderTenWon(rawBase);
    const cappedMeetings = activeDays > 0 ? Math.min(cleanMeetings, TONGJANG_MAX_MEETINGS) : 0;
    const meetingAllowance = cappedMeetings * TONGJANG_MEETING_RATE;

    return {
      memberId: member.id,
      memberName: member.name,
      roleTitle: member.roleTitle,
      paymentMonth: resolvedPaymentMonth,
      activeDays,
      totalDaysInMonth,
      baseAllowance,
      meetingCount: cappedMeetings,
      meetingAllowance,
      totalAllowance: baseAllowance + meetingAllowance,
    };
  }

  if (allowanceType === 'MEETING_ONLY') {
    const validMeetings = activeDays > 0 ? cleanMeetings : 0;
    const meetingAllowance = validMeetings * COMMITTEE_MEETING_RATE;
    return {
      memberId: member.id,
      memberName: member.name,
      roleTitle: member.roleTitle,
      paymentMonth: resolvedPaymentMonth,
      activeDays,
      totalDaysInMonth,
      baseAllowance: 0,
      meetingCount: validMeetings,
      meetingAllowance,
      totalAllowance: meetingAllowance,
    };
  }

  return {
    memberId: member.id,
    memberName: member.name,
    roleTitle: member.roleTitle,
    paymentMonth: resolvedPaymentMonth,
    activeDays,
    totalDaysInMonth,
    baseAllowance: 0,
    meetingCount: 0,
    meetingAllowance: 0,
    totalAllowance: 0,
  };
}
