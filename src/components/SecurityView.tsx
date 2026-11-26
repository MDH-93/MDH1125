import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Database,
  KeyRound,
  Lock,
  Pencil,
  ShieldCheck,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  deleteStaffProfile,
  manageSessionPin,
  switchSessionRole,
  updateStaffProfile,
  upsertStaffRole,
} from '../lib/apiClient';
import type { AuditLog, RbacRole, SessionInfo, StaffProfile } from '../types/domain';

interface SecurityViewProps {
  session: SessionInfo;
  staffProfiles: StaffProfile[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

export function SecurityView({
  session,
  staffProfiles,
  auditLogs,
  onRefresh,
}: SecurityViewProps) {
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [department, setDepartment] = useState('다정동 행정복지센터 민원행정팀');
  const [role, setRole] = useState<RbacRole>('staff');
  const [savingRole, setSavingRole] = useState(false);

  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editPhone, setEditPhone] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState<RbacRole>('staff');

  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [busyStaffUid, setBusyStaffUid] = useState<string | null>(null);
  const [staffError, setStaffError] = useState('');
  const [staffMsg, setStaffMsg] = useState('');

  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [pinError, setPinError] = useState('');

  const handleSwitchRole = async (nextRole: RbacRole) => {
    await switchSessionRole(nextRole);
    await onRefresh();
  };

  const handleSetPin = async (e: FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinMsg('');
    try {
      await manageSessionPin('set', newPin);
      setNewPin('');
      setPinMsg('보안 PIN 잠금이 활성화되었습니다. 우측 상단 또는 아래 버튼으로 화면을 잠글 수 있습니다.');
      await onRefresh();
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'PIN 설정에 실패했습니다.');
    }
  };

  const handleDisablePin = async () => {
    setPinError('');
    setPinMsg('');
    try {
      await manageSessionPin('disable');
      setPinMsg('보안 PIN 잠금이 해제되었습니다.');
      await onRefresh();
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'PIN 해제에 실패했습니다.');
    }
  };

  const handleAssignRole = async (e: FormEvent) => {
    e.preventDefault();
    if (session.role !== 'admin' || !phone.trim() || !displayName.trim()) return;
    setSavingRole(true);
    setStaffError('');
    setStaffMsg('');
    try {
      await upsertStaffRole({
        phone: phone.trim(),
        displayName: displayName.trim(),
        department: department.trim(),
        role,
      });
      setPhone('');
      setDisplayName('');
      setStaffMsg('담당 직원 정보가 저장되었습니다.');
      await onRefresh();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : '담당 직원 등록에 실패했습니다.');
    } finally {
      setSavingRole(false);
    }
  };

  const startEditStaff = (sp: StaffProfile) => {
    setStaffError('');
    setStaffMsg('');
    setConfirmDeleteUid(null);
    setEditingUid(sp.uid);
    setEditPhone(sp.phone);
    setEditDisplayName(sp.displayName);
    setEditDepartment(sp.department);
    setEditRole(sp.role);
  };

  const handleSaveEditStaff = async (e: FormEvent, uid: string) => {
    e.preventDefault();
    if (session.role !== 'admin') return;
    setBusyStaffUid(uid);
    setStaffError('');
    setStaffMsg('');
    try {
      await updateStaffProfile(uid, {
        phone: editPhone.trim(),
        displayName: editDisplayName.trim(),
        department: editDepartment.trim(),
        role: editRole,
      });
      setEditingUid(null);
      setStaffMsg('담당 직원 정보가 수정되었습니다.');
      await onRefresh();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : '담당 직원 수정에 실패했습니다.');
    } finally {
      setBusyStaffUid(null);
    }
  };

  const handleDeleteStaff = async (uid: string) => {
    if (session.role !== 'admin') return;
    setBusyStaffUid(uid);
    setStaffError('');
    setStaffMsg('');
    try {
      await deleteStaffProfile(uid);
      setConfirmDeleteUid(null);
      if (editingUid === uid) setEditingUid(null);
      setStaffMsg('담당 직원이 삭제되었습니다.');
      await onRefresh();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : '담당 직원 삭제에 실패했습니다.');
    } finally {
      setBusyStaffUid(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Current Session & Server-Enforced RBAC Switcher */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-900 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">접근 제어(RBAC) 및 암호화 보안 콘솔</h2>
            </div>
            <p className="text-xs text-slate-500">
              접속 담당자: <span className="font-semibold text-slate-800">{session.displayName}</span> ·{' '}
              <span>{session.department}</span> · 현재 서버 세션 권한:{' '}
              <span className="font-semibold text-blue-900 uppercase">{session.role}</span>
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <span className="text-[11px] font-medium text-slate-500 px-2">RBAC 역할 전환:</span>
            {(['admin', 'staff', 'viewer'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => handleSwitchRole(r)}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold uppercase cursor-pointer whitespace-nowrap shrink-0 ${
                  session.role === r
                    ? 'bg-white text-blue-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
            <div className="font-bold text-slate-900">Admin (총괄 관리자)</div>
            <p className="text-slate-600 leading-relaxed">
              전체 단체·위원·수당 정산 CRUD, 개인정보 복호화, 직원 RBAC 권한 부여, PIN 설정 및 감사 로그 열람
            </p>
          </div>
          <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
            <div className="font-bold text-slate-900">Staff (담당 주무관)</div>
            <p className="text-slate-600 leading-relaxed">
              직능단체 명단·수당 정산·공문 생성 및 개인정보 복호화 열람(열람 시 감사 로그 자동 기록)
            </p>
          </div>
          <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
            <div className="font-bold text-slate-900">Viewer (열람 전용)</div>
            <p className="text-slate-600 leading-relaxed">
              비민감 명단·통계만 열람 가능. 서버 API가 개인정보 조회 및 모든 등록/수정 요청을 HTTP 403으로 차단
            </p>
          </div>
        </div>
      </section>

      {/* Internal Security PIN Lock (Replaces Google Login) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-900" />
              <h3 className="text-base font-semibold text-slate-900">행정 보안 PIN 잠금 설정 (선택)</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              외부 계정 로그인 없이도 공용 PC·모바일 자리 비움 시 4~8자리 숫자 PIN으로 화면을 잠글 수
              있습니다. (scrypt 솔트 해시 저장)
            </p>
          </div>
          {session.pinEnabled && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await manageSessionPin('lock');
                  await onRefresh();
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                지금 화면 잠그기
              </button>
              {session.role === 'admin' && (
                <button
                  type="button"
                  onClick={handleDisablePin}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  PIN 해제
                </button>
              )}
            </div>
          )}
        </div>

        {session.role === 'admin' && (
          <form onSubmit={handleSetPin} className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4,8}"
              required
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder={session.pinEnabled ? '새 보안 PIN (4~8자리 숫자)' : '보안 PIN 설정 (4~8자리 숫자)'}
              className="min-h-[44px] w-64 px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-sm"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {session.pinEnabled ? 'PIN 변경' : '보안 PIN 활성화'}
            </button>
          </form>
        )}

        {pinMsg && <p className="text-xs text-emerald-700">{pinMsg}</p>}
        {pinError && <p className="text-xs text-red-700">{pinError}</p>}
      </section>

      {/* Database Schema & Security Architecture Spec */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <Database className="w-4 h-4 text-blue-900 shrink-0" />
          <h3 className="text-base font-semibold text-slate-900">
            데이터베이스 스키마 및 개인정보보호 설계안
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">데이터 영역</th>
                <th className="py-3 px-4">저장 데이터</th>
                <th className="py-3 px-4">암호화 · 무결성</th>
                <th className="py-3 px-4">RBAC 접근 제어</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-3 px-4 font-mono text-slate-900">members</td>
                <td className="py-3 px-4">성명, 직책, 담당구역, 최초임명일, 임기, 단체명</td>
                <td className="py-3 px-4">SHA-256 dedupKey (성별·연락처 등 PII 미포함)</td>
                <td className="py-3 px-4">Admin · Staff 쓰기, Viewer 읽기만</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-mono text-blue-900 font-semibold">piiByMemberId</td>
                <td className="py-3 px-4">성별, 연락처, 주소, 은행계좌, 생년월일</td>
                <td className="py-3 px-4">서버 AES-256-GCM + 마스킹 분리</td>
                <td className="py-3 px-4 font-semibold text-red-700">
                  Viewer 접근 전면 차단 (HTTP 403)
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-mono text-slate-900">settlements</td>
                <td className="py-3 px-4">월별 수당 정산표(일할·절사·회의수당)</td>
                <td className="py-3 px-4">서버 재계산 검증 및 확정 잠금</td>
                <td className="py-3 px-4">지급가능 3개 단체만 허용</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-mono text-slate-900">meetings</td>
                <td className="py-3 px-4">회의 일시·장소·공문서·안내문자</td>
                <td className="py-3 px-4">서버 타임스탬프 및 길이 제한</td>
                <td className="py-3 px-4">Admin · Staff 생성 및 조회</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-mono text-slate-900">auditLogs</td>
                <td className="py-3 px-4">복호화 열람·권한변경·정산확정 이력</td>
                <td className="py-3 px-4">Append-Only (수정·삭제 불가)</td>
                <td className="py-3 px-4">Admin 전용 감사 열람</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            HMAC-SHA256 HttpOnly 서명 세션
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <Lock className="w-3.5 h-3.5" />
            AES-256-GCM 개인정보 격리 암호화
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <KeyRound className="w-3.5 h-3.5" />
            scrypt 보안 PIN 해시 검증
          </span>
        </div>
      </section>

      {/* Admin RBAC Staff Management */}
      {session.role === 'admin' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-blue-900" />
            <h3 className="text-base font-semibold text-slate-900">담당 직원 관리 및 RBAC 권한 설정 (Admin)</h3>
          </div>

          <form onSubmit={handleAssignRole} className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-sm">
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="전화번호 (예: 010-1234-5678)"
              className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg font-mono-num text-xs"
            />
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="성명 (예: 김주무관)"
              className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="소속 팀"
              className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as RbacRole)}
              className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
            >
              <option value="staff">staff (담당 주무관)</option>
              <option value="viewer">viewer (열람 전용)</option>
              <option value="admin">admin (총괄 관리자)</option>
            </select>
            <button
              type="submit"
              disabled={savingRole}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {savingRole ? '반영 중...' : '담당직원 등록'}
            </button>
          </form>

          {staffMsg && <p className="text-xs text-emerald-700">{staffMsg}</p>}
          {staffError && <p className="text-xs text-red-700">{staffError}</p>}

          {staffProfiles.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {staffProfiles.map((sp) => {
                const isEditing = editingUid === sp.uid;
                const isConfirmingDelete = confirmDeleteUid === sp.uid;
                const isBusy = busyStaffUid === sp.uid;
                const isCurrentSession = sp.uid === session.uid;

                return (
                  <div key={sp.uid} className="px-4 py-3 space-y-2.5 text-xs">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSaveEditStaff(e, sp.uid)}
                        className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center"
                      >
                        <input
                          type="tel"
                          required
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          placeholder="전화번호"
                          className="min-h-[40px] px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-num text-xs"
                        />
                        <input
                          type="text"
                          required
                          value={editDisplayName}
                          onChange={(e) => setEditDisplayName(e.target.value)}
                          placeholder="성명"
                          className="min-h-[40px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                        />
                        <input
                          type="text"
                          value={editDepartment}
                          onChange={(e) => setEditDepartment(e.target.value)}
                          placeholder="소속 팀"
                          className="min-h-[40px] sm:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                        />
                        <select
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value as RbacRole)}
                          className="min-h-[40px] px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                        >
                          <option value="staff">staff</option>
                          <option value="viewer">viewer</option>
                          <option value="admin">admin</option>
                        </select>
                        <div className="flex items-center gap-1.5 justify-end">
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {isBusy ? '저장...' : '저장'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingUid(null)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            취소
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 leading-relaxed">
                          <span className="font-semibold text-slate-900">{sp.displayName}</span>
                          {isCurrentSession && (
                            <>
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-emerald-700 font-semibold">현재 접속</span>
                            </>
                          )}
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-num text-slate-700">{sp.phone}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500">{sp.department}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-num font-semibold text-blue-900 uppercase">
                            {sp.role}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditStaff(sp)}
                            disabled={isBusy}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            수정
                          </button>
                          {!isCurrentSession &&
                            (isConfirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStaff(sp.uid)}
                                  disabled={isBusy}
                                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {isBusy ? '삭제...' : '삭제 확인'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(null)}
                                  className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setStaffError('');
                                  setStaffMsg('');
                                  setConfirmDeleteUid(sp.uid);
                                }}
                                disabled={isBusy}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 inline-flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                삭제
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Security Audit Logs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">보안 감사 로그 (최근 50건)</h3>
        </div>
        {session.role !== 'admin' ? (
          <div className="p-6 text-sm text-slate-500">
            보안 감사 로그는 관리자(Admin) 권한에서만 열람할 수 있습니다.
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">기록된 감사 로그가 없습니다.</div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
              >
                <div className="space-y-0.5">
                  <span className="font-semibold text-slate-900">{log.action}</span>
                  <span className="mx-2 text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-700">{log.targetSummary}</span>
                </div>
                <div className="font-mono-num text-slate-500 shrink-0">
                  {log.actorName} ({log.actorRole.toUpperCase()}) ·{' '}
                  {log.createdAt ? new Date(log.createdAt).toLocaleString('ko-KR') : '방금 전'}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
