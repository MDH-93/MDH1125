import type { Member } from '../types/domain';

export type TermAlertLevel = 'expired' | 'expiring_soon' | 'active' | 'dismissed';

export interface TermEvaluation {
  member: Member;
  daysRemaining: number;
  level: TermAlertLevel;
  label: string;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addYearsIsoDate(isoDate: string, years: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
    ? new Date(`${isoDate}T00:00:00`)
    : new Date();
  base.setFullYear(base.getFullYear() + years);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function evaluateMemberTerm(
  member: Member,
  referenceDateStr: string = getTodayIsoDate(),
): TermEvaluation {
  if (member.status === 'dismissed') {
    return {
      member,
      daysRemaining: -999,
      level: 'dismissed',
      label: '해촉',
    };
  }

  const refDate = new Date(`${referenceDateStr}T00:00:00`);
  const endDate = new Date(`${member.termEnd}T00:00:00`);
  const diffMs = endDate.getTime() - refDate.getTime();
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return {
      member,
      daysRemaining,
      level: 'expired',
      label: `만료 (${Math.abs(daysRemaining)}일 경과)`,
    };
  }

  if (daysRemaining <= 30) {
    return {
      member,
      daysRemaining,
      level: 'expiring_soon',
      label: daysRemaining === 0 ? '오늘 만료 (D-Day)' : `만료 임박 (D-${daysRemaining})`,
    };
  }

  return {
    member,
    daysRemaining,
    level: 'active',
    label: `활동중 (D-${daysRemaining})`,
  };
}

export interface DuplicateGroup {
  dedupKey: string;
  name: string;
  memberships: Member[];
}

export function findDuplicateMemberships(members: Member[]): DuplicateGroup[] {
  const activeMembers = members.filter((m) => m.status !== 'dismissed');
  const byKey = new Map<string, Member[]>();

  for (const m of activeMembers) {
    const key = m.dedupKey || m.name;
    const list = byKey.get(key) ?? [];
    list.push(m);
    byKey.set(key, list);
  }

  const duplicates: DuplicateGroup[] = [];
  for (const [dedupKey, memberships] of byKey.entries()) {
    const distinctOrgs = new Set(memberships.map((item) => item.orgId));
    if (memberships.length >= 2 && distinctOrgs.size >= 2) {
      duplicates.push({
        dedupKey,
        name: memberships[0].name,
        memberships,
      });
    }
  }

  return duplicates.sort((a, b) => b.memberships.length - a.memberships.length);
}
