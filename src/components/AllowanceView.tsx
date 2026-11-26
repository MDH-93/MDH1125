import { useMemo, useState } from 'react';
import { Calculator, Check, Download, Lock, Minus, Plus } from 'lucide-react';
import {
  calculateMemberAllowance,
  formatKRW,
  getAllowancePolicySummary,
  isAllowanceEligible,
  TONGJANG_MAX_MEETINGS,
} from '../lib/allowance';
import { saveAllowanceSettlement } from '../lib/apiClient';
import { getTodayIsoDate } from '../lib/termAlerts';
import type { AllowanceSettlement, Member, Organization, RbacRole } from '../types/domain';

interface AllowanceViewProps {
  effectiveRole: RbacRole;
  organizations: Organization[];
  members: Member[];
  settlements: AllowanceSettlement[];
  onRefresh: () => Promise<void>;
}

export function AllowanceView({
  effectiveRole,
  organizations,
  members,
  settlements,
  onRefresh,
}: AllowanceViewProps) {
  const eligibleOrgs = useMemo(
    () => organizations.filter((o) => isAllowanceEligible(o.allowanceType)),
    [organizations],
  );
  const ineligibleOrgs = useMemo(
    () => organizations.filter((o) => !isAllowanceEligible(o.allowanceType)),
    [organizations],
  );

  const [selectedOrgId, setSelectedOrgId] = useState<string>(() => eligibleOrgs[0]?.id ?? '');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getTodayIsoDate().slice(0, 7));
  const [meetingCounts, setMeetingCounts] = useState<Record<string, number>>({});
  const [paymentMonths, setPaymentMonths] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const isViewer = effectiveRole === 'viewer';
  const activeOrg =
    eligibleOrgs.find((o) => o.id === selectedOrgId) ?? eligibleOrgs[0] ?? null;

  const orgMembers = useMemo(() => {
    if (!activeOrg) return [];
    return members.filter((m) => m.orgId === activeOrg.id && m.status !== 'dismissed');
  }, [members, activeOrg]);

  const calculatedItems = useMemo(() => {
    if (!activeOrg || (activeOrg.allowanceType !== 'TONGJANG' && activeOrg.allowanceType !== 'MEETING_ONLY')) {
      return [];
    }
    return orgMembers.map((member) => {
      const defaultMeetings = activeOrg.allowanceType === 'TONGJANG' ? 2 : 1;
      const count = meetingCounts[member.id] ?? defaultMeetings;
      const paymentMonth = paymentMonths[member.id] ?? selectedMonth;
      return calculateMemberAllowance(
        member,
        activeOrg.allowanceType,
        selectedMonth,
        count,
        paymentMonth,
      );
    });
  }, [activeOrg, orgMembers, meetingCounts, paymentMonths, selectedMonth]);

  const totalBase = calculatedItems.reduce((s, i) => s + i.baseAllowance, 0);
  const totalMeeting = calculatedItems.reduce((s, i) => s + i.meetingAllowance, 0);
  const grandTotal = calculatedItems.reduce((s, i) => s + i.totalAllowance, 0);

  const handleAdjustMeeting = (memberId: string, delta: number) => {
    if (!activeOrg) return;
    const defaultMeetings = activeOrg.allowanceType === 'TONGJANG' ? 2 : 1;
    const current = meetingCounts[memberId] ?? defaultMeetings;
    const maxCap = activeOrg.allowanceType === 'TONGJANG' ? TONGJANG_MAX_MEETINGS : 12;
    const next = Math.max(0, Math.min(maxCap, current + delta));
    setMeetingCounts((prev) => ({ ...prev, [memberId]: next }));
  };

  const handlePaymentMonthChange = (memberId: string, value: string) => {
    setPaymentMonths((prev) => ({ ...prev, [memberId]: value || selectedMonth }));
  };

  const handleConfirmSettlement = async () => {
    if (
      isViewer ||
      !activeOrg ||
      (activeOrg.allowanceType !== 'TONGJANG' && activeOrg.allowanceType !== 'MEETING_ONLY') ||
      calculatedItems.length === 0
    ) {
      return;
    }
    setSaving(true);
    setSavedNotice('');
    try {
      const effectiveCounts: Record<string, number> = {};
      const effectivePaymentMonths: Record<string, string> = {};
      for (const item of calculatedItems) {
        effectiveCounts[item.memberId] = item.meetingCount;
        effectivePaymentMonths[item.memberId] = item.paymentMonth;
      }
      await saveAllowanceSettlement({
        orgId: activeOrg.id,
        month: selectedMonth,
        meetingCounts: effectiveCounts,
        paymentMonths: effectivePaymentMonths,
      });
      await onRefresh();
      setSavedNotice(`${selectedMonth} ${activeOrg.name} 수당 정산이 서버 검증 후 확정 저장되었습니다.`);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadCsv = () => {
    if (!activeOrg || calculatedItems.length === 0) return;
    const headers = [
      '정산월',
      '수당지급월',
      '단체명',
      '성명',
      '직책',
      '재임일수',
      '월총일수',
      '기본수당(10원미만절사)',
      '회의참석횟수',
      '회의수당',
      '총지급액',
    ];
    const rows = calculatedItems.map((item) => [
      selectedMonth,
      item.paymentMonth,
      activeOrg.name,
      item.memberName,
      item.roleTitle,
      String(item.activeDays),
      String(item.totalDaysInMonth),
      item.baseAllowance.toLocaleString('ko-KR'),
      String(item.meetingCount),
      item.meetingAllowance.toLocaleString('ko-KR'),
      item.totalAllowance.toLocaleString('ko-KR'),
    ]);
    const escapeCsvCell = (value: string) => {
      const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csvContent =
      '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `다정동_${activeOrg.name}_${selectedMonth}_수당정산.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Organization Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-blue-900 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">직능단체 수당 정산</h2>
            </div>
            <p className="text-xs text-slate-500">
              관련 조례에 따라 통장협의회, 주민자치회, 지역사회보장협의체만 수당 지급이 가능합니다.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600" htmlFor="settlement-month">
              정산 월
            </label>
            <input
              id="settlement-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num bg-white"
            />
          </div>
        </div>

        {/* Eligible Org Tabs + Non-eligible Notice */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {eligibleOrgs.map((org) => (
              <button
                key={org.id}
                type="button"
                onClick={() => {
                  setSelectedOrgId(org.id);
                  setSavedNotice('');
                }}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeOrg?.id === org.id
                    ? 'bg-blue-900 text-white'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                }`}
              >
                {org.name}
              </button>
            ))}
            {ineligibleOrgs.map((org) => (
              <span
                key={org.id}
                title="수당 지급 비대상 단체"
                className="min-h-[44px] px-3 py-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Lock className="w-3 h-3" />
                {org.name} (지급불가)
              </span>
            ))}
          </div>

          {activeOrg && (
            <div className="text-xs text-blue-950 bg-blue-50/70 border border-blue-200 rounded-lg px-3.5 py-2.5">
              적용 기준: {getAllowancePolicySummary(activeOrg.allowanceType)}
            </div>
          )}
        </div>
      </section>

      {!activeOrg ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          수당 지급 대상 단체(통장협의회, 주민자치회, 지역사회보장협의체)를 먼저 등록해 주세요.
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Summary Strip */}
          <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-3 gap-4 sm:gap-8">
              <div>
                <div className="text-xs text-slate-500">기본수당 합계</div>
                <div className="text-base sm:text-lg font-bold text-slate-900 font-mono-num mt-0.5">
                  {formatKRW(totalBase)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">회의수당 합계</div>
                <div className="text-base sm:text-lg font-bold text-slate-900 font-mono-num mt-0.5">
                  {formatKRW(totalMeeting)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">총 지급액</div>
                <div className="text-base sm:text-lg font-bold text-blue-900 font-mono-num mt-0.5">
                  {formatKRW(grandTotal)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={calculatedItems.length === 0}
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                CSV 내역서
              </button>
              {!isViewer && (
                <button
                  type="button"
                  onClick={handleConfirmSettlement}
                  disabled={saving || calculatedItems.length === 0}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  {saving ? '확정 중...' : '정산 내역 확정 저장'}
                </button>
              )}
            </div>
          </div>

          {savedNotice && (
            <div className="px-5 py-3 bg-emerald-50 border-b border-emerald-200 text-xs font-medium text-emerald-800">
              {savedNotice}
            </div>
          )}

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">위원명</th>
                  <th className="py-3 px-4">직책</th>
                  <th className="py-3 px-4">수당 지급월</th>
                  <th className="py-3 px-4 text-right">재임일수</th>
                  <th className="py-3 px-4 text-right">기본수당 (10원 절사)</th>
                  <th className="py-3 px-4 text-center">회의 참석</th>
                  <th className="py-3 px-4 text-right">회의수당</th>
                  <th className="py-3 px-4 text-right">총 지급액</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {calculatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      등록된 활동 위원이 없습니다.
                    </td>
                  </tr>
                ) : (
                  calculatedItems.map((item) => {
                    const isProrated =
                      activeOrg.allowanceType === 'TONGJANG' &&
                      item.activeDays > 0 &&
                      item.activeDays < item.totalDaysInMonth;
                    return (
                      <tr key={item.memberId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {item.memberName}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{item.roleTitle}</td>
                        <td className="py-3 px-4">
                          {isViewer ? (
                            <span className="font-mono-num text-xs text-slate-700">
                              {item.paymentMonth}
                            </span>
                          ) : (
                            <input
                              type="month"
                              aria-label={`${item.memberName} 수당 지급월`}
                              value={item.paymentMonth}
                              onChange={(e) =>
                                handlePaymentMonthChange(item.memberId, e.target.value)
                              }
                              className="min-h-[38px] px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-mono-num bg-white text-slate-900"
                            />
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                          {item.activeDays} / {item.totalDaysInMonth}일
                          {isProrated && (
                            <span className="block text-[11px] text-amber-700">일할계산</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                          {formatKRW(item.baseAllowance)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              disabled={isViewer}
                              onClick={() => handleAdjustMeeting(item.memberId, -1)}
                              aria-label="회의 횟수 감소"
                              className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center font-mono-num font-semibold">
                              {item.meetingCount}회
                            </span>
                            <button
                              type="button"
                              disabled={isViewer}
                              onClick={() => handleAdjustMeeting(item.memberId, 1)}
                              aria-label="회의 횟수 증가"
                              className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                          {formatKRW(item.meetingAllowance)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-blue-900">
                          {formatKRW(item.totalAllowance)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {calculatedItems.map((item) => (
              <div key={item.memberId} className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-900">{item.memberName}</div>
                    <div className="text-xs text-slate-500">
                      {item.roleTitle} · 재임 {item.activeDays}/{item.totalDaysInMonth}일
                    </div>
                  </div>
                  <div className="text-right font-mono-num font-bold text-blue-900 text-base">
                    {formatKRW(item.totalAllowance)}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-medium text-slate-600 shrink-0">수당 지급월</span>
                  {isViewer ? (
                    <span className="font-mono-num font-medium text-slate-900">
                      {item.paymentMonth}
                    </span>
                  ) : (
                    <input
                      type="month"
                      aria-label={`${item.memberName} 수당 지급월`}
                      value={item.paymentMonth}
                      onChange={(e) => handlePaymentMonthChange(item.memberId, e.target.value)}
                      className="min-h-[40px] px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-mono-num bg-white text-slate-900"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50 rounded-lg p-3">
                  <div>
                    <div>기본수당: <span className="font-mono-num font-medium text-slate-900">{formatKRW(item.baseAllowance)}</span></div>
                    <div className="mt-0.5">회의수당: <span className="font-mono-num font-medium text-slate-900">{formatKRW(item.meetingAllowance)}</span></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isViewer}
                      onClick={() => handleAdjustMeeting(item.memberId, -1)}
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-white flex items-center justify-center"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-mono-num font-semibold text-sm px-1">
                      {item.meetingCount}회
                    </span>
                    <button
                      type="button"
                      disabled={isViewer}
                      onClick={() => handleAdjustMeeting(item.memberId, 1)}
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-white flex items-center justify-center"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Confirmed Settlement History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">확정 저장된 정산 이력</h3>
        </div>
        {settlements.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">아직 확정 저장된 수당 정산 내역이 없습니다.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {settlements.map((s) => {
              const payMonths = Array.from(
                new Set(s.items.map((item) => item.paymentMonth || s.month)),
              );
              const payLabel =
                payMonths.length === 1
                  ? payMonths[0]
                  : `${payMonths[0]} 외 ${payMonths.length - 1}건`;
              return (
                <div
                  key={s.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <span className="font-mono-num font-semibold text-slate-900">
                      정산 {s.month}
                    </span>
                    <span className="mx-2 text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-num text-xs text-slate-700">
                      지급월 {payLabel}
                    </span>
                    <span className="mx-2 text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-slate-800">{s.orgName}</span>
                    <span className="mx-2 text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-slate-500 font-mono-num">대상 {s.memberCount}명</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-emerald-700">확정잠금</span>
                    <span className="font-mono-num font-bold text-blue-900">
                      {formatKRW(s.totalAmount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
