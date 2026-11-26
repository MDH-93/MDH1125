import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Plus, Search, ShieldAlert, Trash2, UserPlus, X } from 'lucide-react';
import { getAllowancePolicySummary } from '../lib/allowance';
import {
  createMemberWithPii,
  createOrganization,
  decryptMemberGenders,
  decryptMemberPii,
  deleteMemberRecord,
  fetchMaskedMemberPii,
  updateMemberStatusOrTerm,
} from '../lib/apiClient';
import { addYearsIsoDate, evaluateMemberTerm, getTodayIsoDate } from '../lib/termAlerts';
import {
  ORG_CATEGORIES,
  type DecryptedMemberPii,
  type MaskedMemberPii,
  type Member,
  type OrgCategory,
  type Organization,
  type RbacRole,
} from '../types/domain';

interface RosterViewProps {
  effectiveRole: RbacRole;
  organizations: Organization[];
  members: Member[];
  onRefresh: () => Promise<void>;
}

export function RosterView({
  effectiveRole,
  organizations,
  members,
  onRefresh,
}: RosterViewProps) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'expiring_soon' | 'expired' | 'dismissed'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Decrypted gender map (only populated when admin/staff explicitly requests decryption)
  const [decryptedGenders, setDecryptedGenders] = useState<Record<string, string> | null>(null);
  const [genderLoading, setGenderLoading] = useState(false);

  // Modals
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [inspectMember, setInspectMember] = useState<Member | null>(null);
  const [maskedPii, setMaskedPii] = useState<MaskedMemberPii | null>(null);
  const [decryptedPii, setDecryptedPii] = useState<DecryptedMemberPii | null>(null);
  const [piiLoading, setPiiLoading] = useState(false);
  const [piiError, setPiiError] = useState('');

  // Organization form
  const [orgName, setOrgName] = useState('');
  const [orgCategory, setOrgCategory] = useState<OrgCategory>('통장협의회');
  const [chairName, setChairName] = useState('');
  const [meetingCycle, setMeetingCycle] = useState('매월 둘째 주 화요일');
  const [orgDesc, setOrgDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Member form
  const [memOrgId, setMemOrgId] = useState('');
  const [memName, setMemName] = useState('');
  const [memRoleTitle, setMemRoleTitle] = useState('위원');
  const [memZoneCode, setMemZoneCode] = useState('');
  const [memInitialAppointedDate, setMemInitialAppointedDate] = useState(getTodayIsoDate());
  const [memTermStart, setMemTermStart] = useState(getTodayIsoDate());
  const [memTermEnd, setMemTermEnd] = useState(() => addYearsIsoDate(getTodayIsoDate(), 2));
  const [memGender, setMemGender] = useState<'남성' | '여성'>('남성');
  const [memPhone, setMemPhone] = useState('');
  const [memAddress, setMemAddress] = useState('');
  const [memBankName, setMemBankName] = useState('NH농협');
  const [memBankAccount, setMemBankAccount] = useState('');
  const [memBirthDate, setMemBirthDate] = useState('1975-01-01');
  const [memNote, setMemNote] = useState('');

  const today = getTodayIsoDate();
  const isViewer = effectiveRole === 'viewer';

  const filteredMembers = members
    .map((m) => ({ member: m, evalResult: evaluateMemberTerm(m, today) }))
    .filter(({ member, evalResult }) => {
      if (selectedOrgId !== 'ALL' && member.orgId !== selectedOrgId) return false;
      if (statusFilter !== 'all' && evalResult.level !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          member.name.toLowerCase().includes(q) ||
          member.roleTitle.toLowerCase().includes(q) ||
          member.zoneCode.toLowerCase().includes(q) ||
          member.orgName.toLowerCase().includes(q)
        );
      }
      return true;
    });

  const handleToggleGenderDecrypt = async () => {
    if (isViewer) return;
    if (decryptedGenders) {
      setDecryptedGenders(null);
      return;
    }
    setGenderLoading(true);
    try {
      const res = await decryptMemberGenders();
      setDecryptedGenders(res.genders);
      await onRefresh();
    } finally {
      setGenderLoading(false);
    }
  };

  const handleOpenInspect = async (member: Member) => {
    setInspectMember(member);
    setMaskedPii(null);
    setDecryptedPii(null);
    setPiiError('');
    if (isViewer) {
      setPiiError('열람자(Viewer) 권한에서는 성별·연락처·주소·계좌번호 등 개인정보 조회가 서버에서 차단됩니다.');
      return;
    }
    setPiiLoading(true);
    try {
      const res = await fetchMaskedMemberPii(member.id);
      setMaskedPii(res.masked);
    } catch (err) {
      setPiiError(err instanceof Error ? err.message : '개인정보 접근 권한이 없습니다.');
    } finally {
      setPiiLoading(false);
    }
  };

  const handleDecryptPii = async () => {
    if (!inspectMember || isViewer) return;
    setPiiLoading(true);
    setPiiError('');
    try {
      const res = await decryptMemberPii(inspectMember.id);
      setDecryptedPii(res.decrypted);
      await onRefresh();
    } catch (err) {
      setPiiError(err instanceof Error ? err.message : '개인정보 복호화 권한이 없습니다.');
    } finally {
      setPiiLoading(false);
    }
  };

  const handleCreateOrg = async (e: FormEvent) => {
    e.preventDefault();
    if (!orgName.trim() || isViewer) return;
    setSubmitting(true);
    try {
      await createOrganization({
        name: orgName,
        category: orgCategory,
        chairName,
        meetingCycle,
        description: orgDesc,
      });
      setOrgName('');
      setChairName('');
      setOrgDesc('');
      setShowOrgModal(false);
      await onRefresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateMember = async (e: FormEvent) => {
    e.preventDefault();
    const targetOrg = organizations.find((o) => o.id === (memOrgId || organizations[0]?.id));
    if (!targetOrg || !memName.trim() || isViewer) return;
    setSubmitting(true);
    try {
      await createMemberWithPii({
        orgId: targetOrg.id,
        name: memName,
        roleTitle: memRoleTitle,
        zoneCode: memZoneCode,
        initialAppointedDate: memInitialAppointedDate || memTermStart,
        termStart: memTermStart,
        termEnd: memTermEnd,
        note: memNote,
        phone: memPhone,
        address: memAddress,
        bankName: memBankName,
        bankAccount: memBankAccount,
        birthDate: memBirthDate,
        gender: memGender,
      });
      setMemName('');
      setMemZoneCode('');
      setMemPhone('');
      setMemAddress('');
      setMemBankAccount('');
      setMemNote('');
      setShowMemberModal(false);
      setDecryptedGenders(null);
      await onRefresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendTwoYears = async (member: Member) => {
    if (isViewer) return;
    const nextEnd = addYearsIsoDate(member.termEnd, 2);
    await updateMemberStatusOrTerm(member.id, {
      termEnd: nextEnd,
      status: 'active',
      alertSent30d: false,
      note: `${member.note ? member.note + ' / ' : ''}2년 연임 처리`,
    });
    if (inspectMember?.id === member.id) {
      setInspectMember({ ...member, termEnd: nextEnd, status: 'active' });
    }
    await onRefresh();
  };

  const handleDismissMember = async (member: Member) => {
    if (isViewer) return;
    await updateMemberStatusOrTerm(member.id, {
      status: 'dismissed',
      termEnd: today,
    });
    setInspectMember(null);
    await onRefresh();
  };

  const renderGenderCell = (memberId: string) => {
    if (!isViewer && decryptedGenders && decryptedGenders[memberId]) {
      return <span className="text-slate-900 font-medium">{decryptedGenders[memberId]}</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 text-slate-500 text-xs">
        <Lock className="w-3 h-3 text-slate-400" />
        분리보호
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">직능단체 및 위원 명단 관리</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              성별·연락처·주소·계좌번호는 명단과 분리하여 AES-256-GCM 암호화 저장하며, 기본 마스킹으로 보호됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isViewer && (
              <>
                <button
                  type="button"
                  onClick={handleToggleGenderDecrypt}
                  disabled={genderLoading || members.length === 0}
                  className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {decryptedGenders ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-blue-900" />}
                  {genderLoading ? '복호화 중...' : decryptedGenders ? '성별 다시 가리기' : '성별 복호화 열람'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOrgModal(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  단체 등록
                </button>
                <button
                  type="button"
                  disabled={organizations.length === 0}
                  onClick={() => {
                    setMemOrgId(selectedOrgId !== 'ALL' ? selectedOrgId : organizations[0]?.id ?? '');
                    setShowMemberModal(true);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  위원 등록
                </button>
              </>
            )}
          </div>
        </div>

        {/* Organization Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedOrgId('ALL')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedOrgId === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            전체 ({members.length})
          </button>
          {organizations.map((org) => {
            const count = members.filter((m) => m.orgId === org.id).length;
            return (
              <button
                key={org.id}
                type="button"
                onClick={() => setSelectedOrgId(org.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedOrgId === org.id
                    ? 'bg-blue-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {org.name} ({count})
              </button>
            );
          })}
        </div>

        {/* Search + Status Filter */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="성명, 직책, 담당구역, 단체명 검색"
              className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                ['all', '전체'],
                ['active', '활동중'],
                ['expiring_soon', '만료임박 D-30'],
                ['expired', '만료'],
                ['dismissed', '해촉'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  statusFilter === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {selectedOrgId !== 'ALL' && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            {(() => {
              const org = organizations.find((o) => o.id === selectedOrgId);
              if (!org) return null;
              return `${org.name} · 회장/위원장: ${org.chairName || '미지정'} · 회의주기: ${org.meetingCycle} · ${getAllowancePolicySummary(org.allowanceType)}`;
            })()}
          </div>
        )}
      </div>

      {/* Desktop Table with Separate Columns */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
              <th className="py-3 px-3.5">성명</th>
              <th className="py-3 px-3.5">소속 직능단체</th>
              <th className="py-3 px-3.5">직책</th>
              <th className="py-3 px-3.5">담당구역</th>
              <th className="py-3 px-3.5">최초 임명일</th>
              <th className="py-3 px-3.5">임기 기간</th>
              <th className="py-3 px-3.5">성별 (분리)</th>
              <th className="py-3 px-3.5">임기 상태</th>
              <th className="py-3 px-3.5 text-right">개인정보 · 관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
            {filteredMembers.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                  조건에 해당하는 위원이 없습니다.
                </td>
              </tr>
            ) : (
              filteredMembers.map(({ member, evalResult }) => (
                <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-3.5 font-semibold text-slate-900 whitespace-nowrap">
                    {member.name}
                  </td>
                  <td className="py-3 px-3.5 text-slate-700 whitespace-nowrap">{member.orgName}</td>
                  <td className="py-3 px-3.5 text-slate-700 whitespace-nowrap">{member.roleTitle}</td>
                  <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap">
                    {member.zoneCode || '-'}
                  </td>
                  <td className="py-3 px-3.5 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                    {member.initialAppointedDate || member.termStart}
                  </td>
                  <td className="py-3 px-3.5 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                    {member.termStart} ~ {member.termEnd}
                  </td>
                  <td className="py-3 px-3.5 whitespace-nowrap">{renderGenderCell(member.id)}</td>
                  <td className="py-3 px-3.5 whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold ${
                        evalResult.level === 'expired'
                          ? 'text-red-700'
                          : evalResult.level === 'expiring_soon'
                            ? 'text-amber-700'
                            : evalResult.level === 'dismissed'
                              ? 'text-slate-400'
                              : 'text-emerald-700'
                      }`}
                    >
                      {evalResult.label}
                    </span>
                  </td>
                  <td className="py-3 px-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleOpenInspect(member)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-blue-900" />
                      상세·보안열람
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Touch Cards */}
      <div className="md:hidden space-y-3">
        {filteredMembers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            조건에 해당하는 위원이 없습니다.
          </div>
        ) : (
          filteredMembers.map(({ member, evalResult }) => (
            <button
              key={member.id}
              type="button"
              onClick={() => handleOpenInspect(member)}
              className="w-full text-left bg-white border border-slate-200 rounded-xl p-4 space-y-2 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-slate-900">{member.name}</span>
                  <span className="text-xs text-slate-500">{renderGenderCell(member.id)}</span>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    evalResult.level === 'expired'
                      ? 'text-red-700'
                      : evalResult.level === 'expiring_soon'
                        ? 'text-amber-700'
                        : evalResult.level === 'dismissed'
                          ? 'text-slate-400'
                          : 'text-emerald-700'
                  }`}
                >
                  {evalResult.label}
                </span>
              </div>
              <div className="text-xs text-slate-700">
                {member.orgName} · 직책: {member.roleTitle} · 구역: {member.zoneCode || '-'}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs text-slate-500">
                <span className="font-mono-num">
                  최초 {member.initialAppointedDate || member.termStart} · 임기 ~{member.termEnd}
                </span>
                <span className="text-blue-900 font-medium inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  상세보기
                </span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* PII Inspection Modal / Mobile Bottom Sheet */}
      {inspectMember && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-blue-900">{inspectMember.orgName}</p>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  {inspectMember.name} · {inspectMember.roleTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectMember(null)}
                aria-label="닫기"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2 text-xs bg-slate-50">
              <div className="flex justify-between">
                <span className="text-slate-500">직책</span>
                <span className="font-medium text-slate-900">{inspectMember.roleTitle}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">담당 구역/분과</span>
                <span className="font-medium text-slate-900">{inspectMember.zoneCode || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">최초 임명일</span>
                <span className="font-mono-num text-slate-900">
                  {inspectMember.initialAppointedDate || inspectMember.termStart}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">현 임기</span>
                <span className="font-mono-num text-slate-900">
                  {inspectMember.termStart} ~ {inspectMember.termEnd}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">중복방지 식별해시</span>
                <span className="font-mono-num text-slate-600">{inspectMember.dedupKey.slice(0, 12)}…</span>
              </div>
              {inspectMember.note && (
                <div className="pt-2 border-t border-slate-200 text-slate-600">{inspectMember.note}</div>
              )}
            </div>

            {/* Isolated Encrypted PII Block */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Lock className="w-4 h-4 text-blue-900" />
                  <span>분리 보호 개인정보 (AES-256-GCM)</span>
                </div>
                {!isViewer && !decryptedPii && maskedPii && (
                  <button
                    type="button"
                    onClick={handleDecryptPii}
                    disabled={piiLoading}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    복호화 열람
                  </button>
                )}
                {decryptedPii && (
                  <button
                    type="button"
                    onClick={() => setDecryptedPii(null)}
                    className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    다시 마스킹
                  </button>
                )}
              </div>

              {piiLoading ? (
                <div className="text-xs text-slate-500 py-2">보안 데이터를 불러오는 중...</div>
              ) : piiError ? (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{piiError}</span>
                </div>
              ) : maskedPii ? (
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <span className="text-slate-500">성별 (분리보호)</span>
                    <span className="font-medium text-slate-900">
                      {decryptedPii ? decryptedPii.gender || '-' : maskedPii.genderMasked || '분리보호'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <span className="text-slate-500">연락처</span>
                    <span className="font-mono-num font-medium text-slate-900">
                      {decryptedPii ? decryptedPii.phone || '-' : maskedPii.phoneMasked || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <span className="text-slate-500">거주지 주소</span>
                    <span className="text-right font-medium text-slate-900">
                      {decryptedPii ? decryptedPii.address || '-' : maskedPii.addressMasked || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <span className="text-slate-500">수당 지급 계좌</span>
                    <span className="font-mono-num font-medium text-slate-900">
                      {maskedPii.bankName ? `${maskedPii.bankName} ` : ''}
                      {decryptedPii
                        ? decryptedPii.bankAccount || '미등록'
                        : maskedPii.bankAccountMasked || '미등록'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1">
                    <span className="text-slate-500">생년월일</span>
                    <span className="font-mono-num text-slate-900">
                      {decryptedPii ? decryptedPii.birthDate || '-' : maskedPii.birthDateMasked || '-'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500">등록된 개인정보가 없습니다.</div>
              )}

              {decryptedPii && (
                <p className="text-[11px] text-amber-700">
                  복호화 열람 내역이 보안 감사 로그(AuditLog)에 자동 기록되었습니다.
                </p>
              )}
            </div>

            {!isViewer && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExtendTwoYears(inspectMember)}
                    className="min-h-[44px] px-3.5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    임기 2년 연임
                  </button>
                  {inspectMember.status !== 'dismissed' && (
                    <button
                      type="button"
                      onClick={() => handleDismissMember(inspectMember)}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                    >
                      해촉 처리
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteMemberRecord(inspectMember.id);
                    setInspectMember(null);
                    await onRefresh();
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  명단 삭제
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Organization Modal */}
      {showOrgModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateOrg}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">새 직능단체 등록</h3>
              <button
                type="button"
                onClick={() => setShowOrgModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">단체 구분</label>
                <select
                  value={orgCategory}
                  onChange={(e) => setOrgCategory(e.target.value as OrgCategory)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {ORG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">단체 공식 명칭</label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="예: 다정동 통장협의회"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">회장/위원장</label>
                  <input
                    type="text"
                    value={chairName}
                    onChange={(e) => setChairName(e.target.value)}
                    placeholder="성명"
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">정기 회의 주기</label>
                  <input
                    type="text"
                    value={meetingCycle}
                    onChange={(e) => setMeetingCycle(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">단체 설명</label>
                <input
                  type="text"
                  value={orgDesc}
                  onChange={(e) => setOrgDesc(e.target.value)}
                  placeholder="주요 활동 및 근거 조례"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOrgModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? '저장 중...' : '단체 저장'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Member Modal */}
      {showMemberModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateMember}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">직능단체 위원 신규 등록</h3>
              <button
                type="button"
                onClick={() => setShowMemberModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">소속 직능단체</label>
                <select
                  value={memOrgId}
                  onChange={(e) => setMemOrgId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.category})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">성명</label>
                <input
                  type="text"
                  required
                  value={memName}
                  onChange={(e) => setMemName(e.target.value)}
                  placeholder="홍길동"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">최초 임명일</label>
                <input
                  type="date"
                  required
                  value={memInitialAppointedDate}
                  onChange={(e) => setMemInitialAppointedDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">직책</label>
                <input
                  type="text"
                  required
                  value={memRoleTitle}
                  onChange={(e) => setMemRoleTitle(e.target.value)}
                  placeholder="통장 (3통) / 위원"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">담당 구역/분과</label>
                <input
                  type="text"
                  value={memZoneCode}
                  onChange={(e) => setMemZoneCode(e.target.value)}
                  placeholder="가온마을 3단지"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">현 임기 시작일</label>
                <input
                  type="date"
                  required
                  value={memTermStart}
                  onChange={(e) => setMemTermStart(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">현 임기 만료일</label>
                <input
                  type="date"
                  required
                  value={memTermEnd}
                  onChange={(e) => setMemTermEnd(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-blue-900 mb-2">
                  개인정보 (서버 AES-256-GCM 암호화 후 분리 저장)
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">성별 (분리 암호화)</label>
                <select
                  value={memGender}
                  onChange={(e) => setMemGender(e.target.value as '남성' | '여성')}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="남성">남성</option>
                  <option value="여성">여성</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">생년월일 (중복확인용)</label>
                <input
                  type="date"
                  required
                  value={memBirthDate}
                  onChange={(e) => setMemBirthDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">휴대전화</label>
                <input
                  type="tel"
                  value={memPhone}
                  onChange={(e) => setMemPhone(e.target.value)}
                  placeholder="010-1234-5678"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">은행명</label>
                <input
                  type="text"
                  value={memBankName}
                  onChange={(e) => setMemBankName(e.target.value)}
                  placeholder="NH농협"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">수당 지급 계좌번호</label>
                <input
                  type="text"
                  value={memBankAccount}
                  onChange={(e) => setMemBankAccount(e.target.value)}
                  placeholder="352-0000-0000-01"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">거주지 주소</label>
                <input
                  type="text"
                  value={memAddress}
                  onChange={(e) => setMemAddress(e.target.value)}
                  placeholder="세종특별자치시 다정중앙로 ..."
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">비고</label>
                <input
                  type="text"
                  value={memNote}
                  onChange={(e) => setMemNote(e.target.value)}
                  placeholder="특이사항 메모"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMemberModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? '암호화 저장 중...' : '위원 등록'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
