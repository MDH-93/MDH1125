import { AlertCircle, ArrowRight, CheckCircle2, Database, GitCompare, Users, Wallet } from 'lucide-react';
import { calculateMemberAllowance, formatKRW, getAllowanceTypeForCategory, isAllowanceEligible } from '../lib/allowance';
import { evaluateMemberTerm, findDuplicateMemberships, getTodayIsoDate } from '../lib/termAlerts';
import type { Member, NavSection, OrgCategory, Organization, RbacRole } from '../types/domain';

interface OverviewViewProps {
  organizations: Organization[];
  members: Member[];
  effectiveRole: RbacRole;
  seeding: boolean;
  onSeedSample: () => void;
  onNavigate: (section: NavSection) => void;
  onPrepareExpiryNotice: (orgId: string, memberName: string) => void;
  onMarkAlertSent: (member: Member) => void;
}

export function OverviewView({
  organizations,
  members,
  effectiveRole,
  seeding,
  onSeedSample,
  onNavigate,
  onPrepareExpiryNotice,
  onMarkAlertSent,
}: OverviewViewProps) {
  const today = getTodayIsoDate();
  const currentMonth = today.slice(0, 7);

  const evaluations = members.map((m) => evaluateMemberTerm(m, today));
  const urgentAlerts = evaluations
    .filter((e) => e.level === 'expiring_soon' || e.level === 'expired')
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const activeMembers = evaluations.filter((e) => e.level === 'active' || e.level === 'expiring_soon');
  const uniqueActivePeople = new Set(activeMembers.map((e) => e.member.dedupKey || e.member.name)).size;
  const duplicateGroups = findDuplicateMemberships(members);

  // Estimate baseline monthly allowance across eligible active/expiring members (base + 1 sample meeting or base)
  const estimatedMonthlyTotal = members.reduce((sum, m) => {
    const org = organizations.find((o) => o.id === m.orgId);
    const allowanceType =
      org?.allowanceType ?? getAllowanceTypeForCategory(m.orgCategory as OrgCategory);
    if (!isAllowanceEligible(allowanceType)) return sum;
    const item = calculateMemberAllowance(m, allowanceType, currentMonth, allowanceType === 'TONGJANG' ? 2 : 1);
    return sum + item.totalAllowance;
  }, 0);

  if (organizations.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium text-blue-900">세종특별자치시 다정동 행정복지센터</p>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 text-balance">
            직능단체 워크스페이스가 아직 비어 있습니다
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            다정동 표준 직능단체(통장협의회, 주민자치회, 지역사회보장협의체, 새마을협의회,
            바르게살기위원회)와 암호화된 샘플 위원 명단을 불러와 바로 테스트하거나, 직접 단체를 등록할 수
            있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {effectiveRole !== 'viewer' && (
            <button
              type="button"
              onClick={onSeedSample}
              disabled={seeding}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 shrink-0" />
              {seeding ? '암호화 데이터 생성 중...' : '다정동 표준 직능단체 샘플 불러오기'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('roster')}
            className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <span>명단 관리로 이동</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('roster')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 sm:p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>등록 직능단체</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-num">
            {organizations.length}개
          </div>
          <div className="mt-1 text-xs text-slate-500">
            수당 대상 {organizations.filter((o) => isAllowanceEligible(o.allowanceType)).length}개 단체
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('roster')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 sm:p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>활동 위원 (실인원)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-num">
            {activeMembers.length}명
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            중복 제외 실인원 {uniqueActivePeople}명
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('alerts')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 sm:p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>임기 만료 D-30 / 경과</span>
            <AlertCircle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-700 font-mono-num">
            {urgentAlerts.length}명
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            중복가입 {duplicateGroups.length}건 확인 필요
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('allowance')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 sm:p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{currentMonth} 예상 수당</span>
            <Wallet className="w-4 h-4 text-blue-900" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-bold text-blue-900 font-mono-num truncate">
            {formatKRW(estimatedMonthlyTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">10원 미만 절사 기준</div>
        </button>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Urgent 30-day Expiration Alerts */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">임기 만료 30일 전 알림 대상</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                기준일({today}) 대비 30일 이내 만료 예정 또는 임기 경과 위원
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              전체 보기
            </button>
          </div>

          {urgentAlerts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              현재 임기 만료 30일 이내 도래 위원이 없습니다.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {urgentAlerts.map(({ member, level, label }) => (
                <div
                  key={member.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span>{member.name}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-slate-700 truncate">{member.orgName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>{member.roleTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">만료일 {member.termEnd}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          level === 'expired'
                            ? 'font-semibold text-red-700'
                            : 'font-semibold text-amber-700'
                        }
                      >
                        {label}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPrepareExpiryNotice(member.orgId, member.name)}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      만료안내 공문/문자
                    </button>
                    {effectiveRole !== 'viewer' && !member.alertSent30d && (
                      <button
                        type="button"
                        onClick={() => onMarkAlertSent(member)}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-900 hover:bg-blue-800 text-white whitespace-nowrap cursor-pointer"
                      >
                        알림완료
                      </button>
                    )}
                    {member.alertSent30d && (
                      <span className="text-xs font-medium text-emerald-700 px-2">안내완료</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right Column: Duplicate Check + Allowance Summary */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-slate-600 shrink-0" />
                <h2 className="text-base font-semibold text-slate-900">단체별 중복가입 현황</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('alerts')}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                상세 점검
              </button>
            </div>
            {duplicateGroups.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">중복가입 대상자가 감지되지 않았습니다.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {duplicateGroups.map((group) => (
                  <div key={group.dedupKey} className="px-5 py-3.5 space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-slate-900">{group.name}</span>
                      <span className="text-xs font-semibold text-red-700 font-mono-num">
                        {group.memberships.length}개 단체 중복
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {group.memberships.map((m) => `${m.orgName}(${m.roleTitle})`).join(' · ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-slate-900">수당 지급 가능 단체 기준</h2>
              <button
                type="button"
                onClick={() => onNavigate('allowance')}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                정산하기
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="font-semibold text-slate-900">통장협의회</span>
                <span className="font-mono-num text-right text-slate-700">
                  기본 400,000원(일할·10원 미만 절사) + 회의 20,000원(최대 2회)
                </span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="font-semibold text-slate-900">주민자치회</span>
                <span className="font-mono-num text-right text-slate-700">
                  기본수당 없음 · 회의수당 회당 70,000원
                </span>
              </div>
              <div className="flex justify-between gap-3 py-1.5">
                <span className="font-semibold text-slate-900">지역사회보장협의체</span>
                <span className="font-mono-num text-right text-slate-700">
                  기본수당 없음 · 회의수당 회당 70,000원
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
