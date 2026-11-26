import { useState } from 'react';
import { BellRing, CalendarClock, CheckCircle2, GitCompare, MailCheck } from 'lucide-react';
import { updateMemberStatusOrTerm } from '../lib/apiClient';
import {
  addYearsIsoDate,
  evaluateMemberTerm,
  findDuplicateMemberships,
  getTodayIsoDate,
} from '../lib/termAlerts';
import type { Member, RbacRole } from '../types/domain';

interface AlertsAndDuplicatesViewProps {
  effectiveRole: RbacRole;
  members: Member[];
  onRefresh: () => Promise<void>;
  onPrepareExpiryNotice: (orgId: string, memberName: string) => void;
}

export function AlertsAndDuplicatesView({
  effectiveRole,
  members,
  onRefresh,
  onPrepareExpiryNotice,
}: AlertsAndDuplicatesViewProps) {
  const [referenceDate, setReferenceDate] = useState(getTodayIsoDate());
  const [batchProcessing, setBatchProcessing] = useState(false);

  const isViewer = effectiveRole === 'viewer';
  const evaluations = members.map((m) => evaluateMemberTerm(m, referenceDate));
  const alertTargets = evaluations
    .filter((e) => e.level === 'expiring_soon' || e.level === 'expired')
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const pendingNotifications = alertTargets.filter((e) => !e.member.alertSent30d);
  const duplicateGroups = findDuplicateMemberships(members);

  const handleBatchMarkSent = async () => {
    if (isViewer || pendingNotifications.length === 0) return;
    setBatchProcessing(true);
    try {
      for (const item of pendingNotifications) {
        await updateMemberStatusOrTerm(item.member.id, { alertSent30d: true });
      }
      await onRefresh();
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleRenewOneYear = async (member: Member) => {
    if (isViewer) return;
    await updateMemberStatusOrTerm(member.id, {
      termEnd: addYearsIsoDate(member.termEnd, 1),
      status: 'active',
      alertSent30d: false,
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* 30-Day Expiration Engine */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BellRing className="w-5 h-5 text-amber-600 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">임기 만료 30일 전 자동 알림 서비스</h2>
            </div>
            <p className="text-xs text-slate-500">
              기준일 대비 잔여 임기가 30일 이하(D-30 ~ D-0)이거나 이미 만료된 위원을 자동 추출합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
              <CalendarClock className="w-4 h-4 text-slate-500" />
              <span>점검 기준일</span>
              <input
                type="date"
                value={referenceDate}
                onChange={(e) => setReferenceDate(e.target.value)}
                className="bg-transparent font-mono-num text-slate-900 focus:outline-none"
              />
            </label>

            {!isViewer && pendingNotifications.length > 0 && (
              <button
                type="button"
                disabled={batchProcessing}
                onClick={handleBatchMarkSent}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <MailCheck className="w-4 h-4 shrink-0" />
                {batchProcessing
                  ? '기록 중...'
                  : `미발송 ${pendingNotifications.length}명 일괄 알림완료`}
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {alertTargets.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              선택한 기준일({referenceDate}) 기준으로 임기 만료 30일 이내 대상자가 없습니다.
            </div>
          ) : (
            alertTargets.map(({ member, level, label }) => (
              <div
                key={member.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold text-slate-900">{member.name}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-medium text-slate-700">{member.orgName}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600">{member.roleTitle}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-mono-num text-slate-500">
                      임기: {member.termStart} ~ {member.termEnd}
                    </span>
                    <span
                      className={
                        level === 'expired' ? 'font-semibold text-red-700' : 'font-semibold text-amber-700'
                      }
                    >
                      {label}
                    </span>
                    <span className={member.alertSent30d ? 'text-emerald-700' : 'text-slate-500'}>
                      {member.alertSent30d ? '안내 발송 완료' : '안내 발송 대기'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPrepareExpiryNotice(member.orgId, member.name)}
                    className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer"
                  >
                    안내 공문/문자 생성
                  </button>
                  {!isViewer && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRenewOneYear(member)}
                        className="min-h-[44px] px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-900 cursor-pointer"
                      >
                        1년 연임 연장
                      </button>
                      {!member.alertSent30d && (
                        <button
                          type="button"
                          onClick={async () => {
                            await updateMemberStatusOrTerm(member.id, { alertSent30d: true });
                            await onRefresh();
                          }}
                          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          알림 확인
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Cross-Organization Duplicate Detection */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-1">
          <div className="flex items-center gap-2">
            <GitCompare className="w-5 h-5 text-blue-900 shrink-0" />
            <h2 className="text-lg font-bold text-slate-900">단체별 중복가입 확인</h2>
          </div>
          <p className="text-xs text-slate-500">
            성명과 생년월일의 SHA-256 단방향 식별 해시를 대조하여 개인정보 노출 없이 2개 이상 직능단체
            중복가입자를 자동 탐지합니다.
          </p>
        </div>

        {duplicateGroups.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            현재 2개 이상 직능단체에 중복 가입된 위원이 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {duplicateGroups.map((group) => (
              <div key={group.dedupKey} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-slate-900">{group.name}</span>
                    <span className="text-xs font-mono-num text-slate-400">
                      ID:{group.dedupKey.slice(0, 8)}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-red-700">
                    {group.memberships.length}개 직능단체 동시 재임 중
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {group.memberships.map((m) => (
                    <div
                      key={m.id}
                      className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-900">
                        <span>{m.orgName}</span>
                        <span className="text-blue-900">{m.roleTitle}</span>
                      </div>
                      <div className="text-slate-600 font-mono-num">
                        임기: {m.termStart} ~ {m.termEnd} · {m.zoneCode || '구역 미지정'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
