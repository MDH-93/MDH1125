import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Calculator,
  FileText,
  LayoutDashboard,
  Lock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AlertsAndDuplicatesView } from './components/AlertsAndDuplicatesView';
import { AllowanceView } from './components/AllowanceView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NoticesView } from './components/NoticesView';
import { OverviewView } from './components/OverviewView';
import { PinLockScreen } from './components/PinLockScreen';
import { RosterView } from './components/RosterView';
import { SecurityView } from './components/SecurityView';
import {
  fetchSession,
  fetchWorkspace,
  manageSessionPin,
  seedDajeongWorkspace,
  updateMemberStatusOrTerm,
} from './lib/apiClient';
import type {
  AllowanceSettlement,
  AuditLog,
  MeetingNotice,
  Member,
  NavSection,
  NoticeType,
  Organization,
  SessionInfo,
  StaffProfile,
} from './types/domain';

function WorkspaceApp() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [section, setSection] = useState<NavSection>('overview');

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [settlements, setSettlements] = useState<AllowanceSettlement[]>([]);
  const [meetings, setMeetings] = useState<MeetingNotice[]>([]);
  const [staffProfiles, setStaffProfiles] = useState<StaffProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [seeding, setSeeding] = useState(false);

  const [noticePrefill, setNoticePrefill] = useState<{
    orgId?: string;
    noticeType?: NoticeType;
    subjectHint?: string;
  }>({});

  const loadAll = useCallback(async () => {
    setLoadError('');
    try {
      const sess = await fetchSession();
      setSession(sess);
      if (!sess.locked) {
        const data = await fetchWorkspace();
        setOrganizations(data.organizations);
        setMembers(data.members);
        setSettlements(data.settlements);
        setMeetings(data.meetings);
        setStaffProfiles(data.staffProfiles);
        setAuditLogs(data.auditLogs);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '시스템 초기화 중 일시적인 오류가 발생했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">다정동 직능단체 관리 시스템을 불러오는 중...</div>
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">시스템 연결을 확인할 수 없습니다</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            {loadError || '초기 세션 정보를 불러오지 못했습니다. 다시 시도해 주세요.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadAll();
            }}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  if (session.locked) {
    return <PinLockScreen onUnlocked={loadAll} />;
  }

  const handleSeedSample = async () => {
    if (session.role === 'viewer' || seeding) return;
    setSeeding(true);
    try {
      await seedDajeongWorkspace();
      await loadAll();
    } finally {
      setSeeding(false);
    }
  };

  const handlePrepareExpiryNotice = (orgId: string, memberName: string) => {
    setNoticePrefill({
      orgId,
      noticeType: '임기만료안내',
      subjectHint: `${memberName} 위원 임기 만료 도래`,
    });
    setSection('notices');
  };

  const handleMarkAlertSent = async (member: Member) => {
    if (session.role === 'viewer') return;
    await updateMemberStatusOrTerm(member.id, { alertSent30d: true });
    await loadAll();
  };

  const handleHeaderAction = async () => {
    if (session.pinEnabled) {
      await manageSessionPin('lock');
      await loadAll();
    } else {
      setSection('security');
    }
  };

  const navItems: Array<{ key: NavSection; label: string }> = [
    { key: 'overview', label: '종합현황' },
    { key: 'roster', label: '명단관리' },
    { key: 'alerts', label: '임기·중복' },
    { key: 'allowance', label: '수당정산' },
    { key: 'notices', label: '공문·문자' },
    { key: 'security', label: '보안·권한' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Desktop Top Bar (3-zone contract) */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setSection('overview')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            다정동 직능단체 관리
          </button>

          <nav className="flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  section === item.key
                    ? 'border-blue-900 text-blue-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleHeaderAction}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {session.pinEnabled ? <Lock className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {session.pinEnabled ? '화면 잠금' : `권한: ${session.role.toUpperCase()}`}
          </button>
        </div>
      </header>

      {/* Mobile Compact Top Header (<=48px, keeping total sticky <=15%) */}
      <header className="md:hidden sticky top-0 z-30 h-12 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between no-print">
        <button
          type="button"
          onClick={() => setSection('overview')}
          className="text-sm font-bold text-slate-900 truncate"
        >
          다정동 직능단체 관리
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSection('security')}
            aria-label="보안 및 권한"
            className={`min-h-[44px] px-2.5 inline-flex items-center gap-1 text-xs font-medium ${
              section === 'security' ? 'text-blue-900 font-semibold' : 'text-slate-600'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>보안</span>
          </button>
          {session.pinEnabled && (
            <button
              type="button"
              onClick={handleHeaderAction}
              aria-label="화면 잠금"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-600"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Role Banner if Viewer or Staff */}
      {session.role !== 'admin' && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 text-center no-print">
          현재 <strong className="uppercase">{session.role}</strong> 권한으로 접속 중입니다.
          {session.role === 'viewer' && ' (개인정보 조회 및 데이터 등록/수정 차단됨)'}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 md:pb-10">
        {section === 'overview' && (
          <OverviewView
            organizations={organizations}
            members={members}
            effectiveRole={session.role}
            seeding={seeding}
            onSeedSample={handleSeedSample}
            onNavigate={setSection}
            onPrepareExpiryNotice={handlePrepareExpiryNotice}
            onMarkAlertSent={handleMarkAlertSent}
          />
        )}

        {section === 'roster' && (
          <RosterView
            effectiveRole={session.role}
            organizations={organizations}
            members={members}
            onRefresh={loadAll}
          />
        )}

        {section === 'alerts' && (
          <AlertsAndDuplicatesView
            effectiveRole={session.role}
            members={members}
            onRefresh={loadAll}
            onPrepareExpiryNotice={handlePrepareExpiryNotice}
          />
        )}

        {section === 'allowance' && (
          <AllowanceView
            effectiveRole={session.role}
            organizations={organizations}
            members={members}
            settlements={settlements}
            onRefresh={loadAll}
          />
        )}

        {section === 'notices' && (
          <NoticesView
            effectiveRole={session.role}
            organizations={organizations}
            meetings={meetings}
            onRefresh={loadAll}
            initialOrgId={noticePrefill.orgId}
            initialNoticeType={noticePrefill.noticeType}
            initialSubjectHint={noticePrefill.subjectHint}
          />
        )}

        {section === 'security' && (
          <SecurityView
            session={session}
            staffProfiles={staffProfiles}
            auditLogs={auditLogs}
            onRefresh={loadAll}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation (<=56px + safe area) */}
      <nav
        aria-label="모바일 하단 메뉴"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-14">
          {[
            { key: 'overview' as const, label: '종합', Icon: LayoutDashboard },
            { key: 'roster' as const, label: '명단', Icon: Users },
            { key: 'alerts' as const, label: '임기·중복', Icon: BellRing },
            { key: 'allowance' as const, label: '수당', Icon: Calculator },
            { key: 'notices' as const, label: '공문·문자', Icon: FileText },
          ].map(({ key, label, Icon }) => {
            const active = section === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSection(key)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-blue-900 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] tracking-tight whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
