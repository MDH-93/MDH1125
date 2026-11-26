import { useMemo, useState } from 'react';
import { Check, Copy, FileText, MessageSquare, Printer, Save } from 'lucide-react';
import { saveMeetingNotice } from '../lib/apiClient';
import {
  generateOfficialDocument,
  generateSmsMessage,
  getUtf8ByteLength,
} from '../lib/documentGenerator';
import type { MeetingNotice, NoticeType, Organization, RbacRole } from '../types/domain';

interface NoticesViewProps {
  effectiveRole: RbacRole;
  organizations: Organization[];
  meetings: MeetingNotice[];
  onRefresh: () => Promise<void>;
  initialOrgId?: string;
  initialNoticeType?: NoticeType;
  initialSubjectHint?: string;
}

export function NoticesView({
  effectiveRole,
  organizations,
  meetings,
  onRefresh,
  initialOrgId,
  initialNoticeType,
  initialSubjectHint,
}: NoticesViewProps) {
  const defaultOrg = organizations.find((o) => o.id === initialOrgId) ?? organizations[0];

  const [orgId, setOrgId] = useState(defaultOrg?.id ?? '');
  const [noticeType, setNoticeType] = useState<NoticeType>(initialNoticeType ?? '정기회의');
  const [docNumber, setDocNumber] = useState(() => `다정동-${new Date().getFullYear()}-042`);
  const [title, setTitle] = useState(() =>
    initialSubjectHint
      ? `${defaultOrg?.name ?? '직능단체'} ${initialSubjectHint} 안내`
      : `${defaultOrg?.name ?? '다정동 통장협의회'} 정기회의 개최 안내`,
  );
  const [meetingDateTime, setMeetingDateTime] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400000);
    d.setHours(14, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T14:00`;
  });
  const [location, setLocation] = useState('다정동 행정복지센터 2층 대회의실');
  const [agenda, setAgenda] = useState(
    initialNoticeType === '임기만료안내'
      ? '임기 만료 30일 전 도래에 따른 연임 희망 여부 확인\n구비서류(신청서 및 개인정보 동의서) 제출 안내'
      : '2026년 4분기 다정동 시정 주요 홍보사항 전달\n동절기 복지사각지대 발굴 및 환경정비 협조 논의',
  );
  const [contactName, setContactName] = useState('다정동 직능단체 담당자');
  const [contactPhone, setContactPhone] = useState('044-301-6814');

  const [activePreview, setActivePreview] = useState<'doc' | 'sms'>('doc');
  const [copiedTarget, setCopiedTarget] = useState<'doc' | 'sms' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const isViewer = effectiveRole === 'viewer';
  const selectedOrg = organizations.find((o) => o.id === orgId) ?? organizations[0];

  const officialDocText = useMemo(
    () =>
      generateOfficialDocument({
        orgName: selectedOrg?.name ?? '다정동 직능단체',
        noticeType,
        docNumber,
        title,
        meetingDateTime,
        location,
        agenda,
        contactName,
        contactPhone,
      }),
    [selectedOrg, noticeType, docNumber, title, meetingDateTime, location, agenda, contactName, contactPhone],
  );

  const smsText = useMemo(
    () =>
      generateSmsMessage({
        orgName: selectedOrg?.name ?? '다정동 직능단체',
        noticeType,
        docNumber,
        title,
        meetingDateTime,
        location,
        agenda,
        contactName,
        contactPhone,
      }),
    [selectedOrg, noticeType, docNumber, title, meetingDateTime, location, agenda, contactName, contactPhone],
  );

  const smsBytes = getUtf8ByteLength(smsText);

  const handleCopy = async (target: 'doc' | 'sms', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedTarget(target);
    setTimeout(() => setCopiedTarget(null), 1800);
  };

  const handleSaveNotice = async () => {
    if (isViewer || !selectedOrg) return;
    setSaving(true);
    setSavedMsg('');
    try {
      await saveMeetingNotice({
        orgId: selectedOrg.id,
        noticeType,
        docNumber,
        title,
        meetingDateTime,
        location,
        agenda,
        officialDocText,
        smsText,
      });
      await onRefresh();
      setSavedMsg('공문 및 문자 초안이 이력에 안전하게 저장되었습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Input Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
          <div>
            <h2 className="text-lg font-bold text-slate-900">회의·행사 안내 공문/문자 자동 작성</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              일시와 장소, 안건을 입력하면 표준 행정 공문과 모바일 발송 문자가 즉시 생성됩니다.
            </p>
          </div>

          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">대상 직능단체</label>
                <select
                  value={selectedOrg?.id ?? ''}
                  onChange={(e) => {
                    const nextOrg = organizations.find((o) => o.id === e.target.value);
                    setOrgId(e.target.value);
                    if (nextOrg) {
                      setTitle(`${nextOrg.name} ${noticeType} 개최 안내`);
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">안내 유형</label>
                <select
                  value={noticeType}
                  onChange={(e) => {
                    const nextType = e.target.value as NoticeType;
                    setNoticeType(nextType);
                    if (selectedOrg) {
                      setTitle(
                        nextType === '임기만료안내'
                          ? `${selectedOrg.name} 위원 임기 만료 도래 안내`
                          : `${selectedOrg.name} ${nextType} 개최 안내`,
                      );
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="정기회의">정기회의</option>
                  <option value="임시회의">임시회의</option>
                  <option value="지역행사">지역행사</option>
                  <option value="임기만료안내">임기만료안내 (D-30)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">공문 제목</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">일시</label>
                <input
                  type="datetime-local"
                  value={meetingDateTime}
                  onChange={(e) => setMeetingDateTime(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">문서번호</label>
                <input
                  type="text"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">장소</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                주요 안건 및 안내사항 (줄바꿈으로 항목 구분)
              </label>
              <textarea
                rows={4}
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">담당자</label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">행정전화</label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
          </div>

          {savedMsg && (
            <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {savedMsg}
            </div>
          )}

          {!isViewer && (
            <button
              type="button"
              disabled={saving || !selectedOrg}
              onClick={handleSaveNotice}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? '저장 중...' : '작성 문서 이력 저장'}
            </button>
          )}
        </section>

        {/* Live Output Panel */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setActivePreview('doc')}
                className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  activePreview === 'doc' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                표준 공문서
              </button>
              <button
                type="button"
                onClick={() => setActivePreview('sms')}
                className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  activePreview === 'sms' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                안내 문자 (LMS)
              </button>
            </div>

            <div className="flex items-center gap-2">
              {activePreview === 'doc' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleCopy('doc', officialDocText)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedTarget === 'doc' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedTarget === 'doc' ? '복사됨' : '공문 복사'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    인쇄
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleCopy('sms', smsText)}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedTarget === 'sms' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedTarget === 'sms' ? '복사됨' : '문자 복사'}
                </button>
              )}
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {activePreview === 'doc' ? (
              <pre className="print-only-doc whitespace-pre-wrap font-mono text-xs sm:text-[13px] leading-relaxed text-slate-800 bg-slate-50 border border-slate-200 rounded-xl p-5 overflow-x-auto">
                {officialDocText}
              </pre>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>모바일 발송 미리보기</span>
                  <span className="font-mono-num">
                    {smsBytes} Bytes ({smsBytes <= 90 ? 'SMS 단문' : 'LMS 장문'})
                  </span>
                </div>
                <pre className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 bg-slate-50 border border-slate-200 rounded-xl p-5">
                  {smsText}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Saved History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">저장된 공문·문자 발송 이력</h3>
        </div>
        {meetings.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">저장된 공문 및 문자 내역이 없습니다.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {meetings.map((m) => (
              <div
                key={m.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{m.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {m.orgName} · {m.noticeType} · {m.location} ·{' '}
                    <span className="font-mono-num">{m.docNumber}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOrgId(m.orgId);
                    setNoticeType(m.noticeType);
                    setDocNumber(m.docNumber);
                    setTitle(m.title);
                    setMeetingDateTime(m.meetingDateTime);
                    setLocation(m.location);
                    setAgenda(m.agenda);
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 shrink-0 cursor-pointer"
                >
                  편집기로 불러오기
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
