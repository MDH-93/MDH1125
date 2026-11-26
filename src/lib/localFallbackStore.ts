import { calculateMemberAllowance, getAllowanceTypeForCategory } from './allowance';
import type {
  AllowanceSettlement,
  AuditLog,
  DecryptedMemberPii,
  MaskedMemberPii,
  MeetingNotice,
  Member,
  MemberStatus,
  NoticeType,
  OrgCategory,
  Organization,
  RbacRole,
  SessionInfo,
  StaffProfile,
  WorkspacePayload,
} from '../types/domain';

interface LocalPiiRecord {
  memberId: string;
  phoneMasked: string;
  phoneEncrypted: string;
  addressMasked: string;
  addressEncrypted: string;
  bankName: string;
  bankAccountMasked: string;
  bankAccountEncrypted: string;
  birthDate: string;
  genderMasked: string;
  genderEncrypted: string;
  updatedAt: string;
}

interface LocalDatabaseState {
  pinSalt: string;
  pinHash: string;
  organizations: Organization[];
  members: Member[];
  piiByMemberId: Record<string, LocalPiiRecord>;
  settlements: AllowanceSettlement[];
  meetings: MeetingNotice[];
  staffProfiles: StaffProfile[];
  auditLogs: AuditLog[];
}

const IDB_NAME = 'dajeong_civic_secure_v1';
const IDB_VERSION = 1;
const STORE_NAME = 'kv';
const DB_KEY = 'workspace_state';
const CRYPTO_KEY_ID = 'aes_gcm_master_key';

let activeSession: SessionInfo = {
  uid: 'dajeong_admin_01',
  displayName: '다정동 직능단체 담당자',
  department: '세종시 다정동 행정복지센터 민원행정팀',
  role: 'admin',
  pinEnabled: false,
  locked: false,
};

let memoryFallbackDb: LocalDatabaseState | null = null;
let memoryCryptoKey: CryptoKey | null = null;

function randomId(prefix: string): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openSecureIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 열기 실패'));
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await openSecureIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openSecureIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getEncryptionKey(): Promise<CryptoKey> {
  if (memoryCryptoKey) return memoryCryptoKey;
  try {
    const stored = await idbGet<CryptoKey>(CRYPTO_KEY_ID);
    if (stored) {
      memoryCryptoKey = stored;
      return stored;
    }
  } catch {
    // fallback to generating fresh key below
  }
  const generated = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  memoryCryptoKey = generated;
  try {
    await idbSet(CRYPTO_KEY_ID, generated);
  } catch {
    // keep in memory if IndexedDB is blocked
  }
  return generated;
}

async function encryptLocalPii(plaintext: string): Promise<string> {
  const clean = plaintext.trim();
  if (!clean) return '';
  const key = await getEncryptionKey();
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(clean);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipherBuf.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipherBuf), iv.length);
  return `webcrypto-aesgcm:${bytesToBase64(combined)}`;
}

async function decryptLocalPii(ciphertext: string): Promise<string> {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('webcrypto-aesgcm:')) return ciphertext;
  try {
    const key = await getEncryptionKey();
    const raw = base64ToBytes(ciphertext.slice('webcrypto-aesgcm:'.length));
    const iv = raw.slice(0, 12);
    const body = raw.slice(12);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body);
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '[복호화 오류]';
  }
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function computeLocalDedupKey(name: string, birthDate: string): Promise<string> {
  const normalized = `${name.trim().replace(/\s+/g, '')}::${(birthDate || '1970-01-01').trim()}`;
  const full = await sha256Hex(normalized);
  return full.slice(0, 24);
}

async function hashLocalPin(pin: string, salt: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 11) return `${digits.slice(0, 3)}-****-${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 3)}-***-${digits.slice(6)}`;
  return `${clean.slice(0, 3)}****${clean.slice(-2)}`;
}

function maskAddress(address: string): string {
  const clean = address.trim();
  if (!clean) return '';
  const parts = clean.split(/\s+/);
  if (parts.length <= 2) return `${parts[0]} ***`;
  return `${parts.slice(0, 2).join(' ')} *** (${parts.length}어절)`;
}

function maskBankAccount(account: string): string {
  const clean = account.trim();
  if (!clean) return '';
  if (clean.length <= 5) return '****';
  return `${clean.slice(0, 3)}-****-**-${clean.slice(-2)}`;
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate.getTime() + offsetDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createInitialLocalDb(): LocalDatabaseState {
  const now = new Date().toISOString();
  return {
    pinSalt: '',
    pinHash: '',
    organizations: [],
    members: [],
    piiByMemberId: {},
    settlements: [],
    meetings: [],
    staffProfiles: [
      {
        uid: 'dajeong_admin_01',
        phone: '044-301-6814',
        displayName: '다정동 직능단체 담당자',
        department: '세종시 다정동 행정복지센터 민원행정팀',
        role: 'admin',
        approved: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        uid: 'dajeong_staff_02',
        phone: '044-301-6815',
        displayName: '이서준 주무관',
        department: '세종시 다정동 행정복지센터 맞춤형복지팀',
        role: 'staff',
        approved: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        uid: 'dajeong_viewer_03',
        phone: '044-301-6816',
        displayName: '박지민 실무관',
        department: '세종시 다정동 행정복지센터 민원행정팀',
        role: 'viewer',
        approved: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    auditLogs: [
      {
        id: randomId('log'),
        actorName: '시스템 보안 엔진',
        actorRole: 'admin',
        action: '브라우저 격리 보안 저장소 초기화',
        targetSummary: 'Web Crypto AES-256-GCM 개인정보 암호화 및 IndexedDB 저장소 가동',
        createdAt: now,
      },
    ],
  };
}

async function readLocalDb(): Promise<LocalDatabaseState> {
  if (memoryFallbackDb) return memoryFallbackDb;
  try {
    const stored = await idbGet<LocalDatabaseState>(DB_KEY);
    if (stored) {
      memoryFallbackDb = stored;
      return stored;
    }
  } catch {
    // fallback below
  }
  const initial = createInitialLocalDb();
  memoryFallbackDb = initial;
  try {
    await idbSet(DB_KEY, initial);
  } catch {
    // ignore storage quota errors
  }
  return initial;
}

async function saveLocalDb(next: LocalDatabaseState): Promise<void> {
  memoryFallbackDb = next;
  try {
    await idbSet(DB_KEY, next);
  } catch {
    // keep in memory if IndexedDB unavailable
  }
}

function appendLocalAudit(
  db: LocalDatabaseState,
  actorName: string,
  actorRole: RbacRole,
  action: string,
  targetSummary: string,
): void {
  db.auditLogs.unshift({
    id: randomId('log'),
    actorName: actorName.slice(0, 60),
    actorRole,
    action: action.slice(0, 60),
    targetSummary: targetSummary.slice(0, 200),
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs = db.auditLogs.slice(0, 200);
  }
}

function assertUnlocked(db: LocalDatabaseState): void {
  if (db.pinHash && activeSession.locked) {
    throw new Error('보안 PIN 잠금 해제가 필요합니다.');
  }
}

function assertStaffOrAdmin(): void {
  if (activeSession.role === 'viewer') {
    throw new Error('열람자(Viewer) 권한에서는 이 작업을 수행할 수 없습니다.');
  }
}

function assertAdmin(): void {
  if (activeSession.role !== 'admin') {
    throw new Error('관리자(Admin) 권한이 필요합니다.');
  }
}

export async function localFetchSession(): Promise<SessionInfo> {
  const db = await readLocalDb();
  const pinEnabled = Boolean(db.pinHash);
  if (pinEnabled && activeSession.locked) {
    return { ...activeSession, pinEnabled: true, locked: true };
  }
  activeSession = {
    ...activeSession,
    pinEnabled,
    locked: Boolean(pinEnabled && activeSession.locked),
  };
  return { ...activeSession };
}

export async function localSwitchSessionRole(role: RbacRole): Promise<SessionInfo> {
  const db = await readLocalDb();
  assertUnlocked(db);
  const matched = db.staffProfiles.find((s) => s.role === role);
  activeSession = {
    uid: matched?.uid ?? activeSession.uid,
    displayName: matched?.displayName ?? activeSession.displayName,
    department: matched?.department ?? activeSession.department,
    role,
    pinEnabled: Boolean(db.pinHash),
    locked: false,
  };
  appendLocalAudit(db, activeSession.displayName, role, 'RBAC 역할 전환', `활성 권한 -> ${role.toUpperCase()}`);
  await saveLocalDb(db);
  return { ...activeSession };
}

export async function localManageSessionPin(
  action: 'set' | 'lock' | 'unlock' | 'disable',
  pin?: string,
): Promise<{ locked: boolean; pinEnabled: boolean }> {
  const db = await readLocalDb();
  const cleanPin = (pin ?? '').trim();

  if (action === 'lock') {
    if (!db.pinHash) throw new Error('먼저 보안 PIN을 설정해 주세요.');
    activeSession = { ...activeSession, locked: true };
    return { locked: true, pinEnabled: true };
  }

  if (action === 'unlock') {
    if (!db.pinHash) {
      activeSession = { ...activeSession, locked: false, pinEnabled: false };
      return { locked: false, pinEnabled: false };
    }
    const candidate = await hashLocalPin(cleanPin, db.pinSalt);
    if (candidate !== db.pinHash) {
      throw new Error('보안 PIN이 일치하지 않습니다.');
    }
    activeSession = { ...activeSession, locked: false, pinEnabled: true };
    appendLocalAudit(db, activeSession.displayName, activeSession.role, '보안 PIN 잠금 해제', '세션 인증 완료');
    await saveLocalDb(db);
    return { locked: false, pinEnabled: true };
  }

  if (action === 'set') {
    if (activeSession.role !== 'admin' || (db.pinHash && activeSession.locked)) {
      throw new Error('관리자(Admin) 잠금 해제 상태에서만 PIN을 변경할 수 있습니다.');
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      throw new Error('보안 PIN은 4~8자리 숫자여야 합니다.');
    }
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    db.pinSalt = salt;
    db.pinHash = await hashLocalPin(cleanPin, salt);
    appendLocalAudit(db, activeSession.displayName, activeSession.role, '보안 PIN 설정', '사내 4~8자리 보안 PIN 활성화');
    await saveLocalDb(db);
    activeSession = { ...activeSession, pinEnabled: true, locked: false };
    return { locked: false, pinEnabled: true };
  }

  if (action === 'disable') {
    if (activeSession.role !== 'admin' || activeSession.locked) {
      throw new Error('관리자 권한으로 잠금 해제 후 PIN을 비활성화할 수 있습니다.');
    }
    db.pinSalt = '';
    db.pinHash = '';
    appendLocalAudit(db, activeSession.displayName, activeSession.role, '보안 PIN 해제', 'PIN 잠금 비활성화');
    await saveLocalDb(db);
    activeSession = { ...activeSession, pinEnabled: false, locked: false };
    return { locked: false, pinEnabled: false };
  }

  throw new Error('잘못된 PIN 요청입니다.');
}

export async function localFetchWorkspace(): Promise<WorkspacePayload> {
  const db = await readLocalDb();
  assertUnlocked(db);
  return {
    organizations: db.organizations,
    members: db.members,
    settlements: db.settlements,
    meetings: db.meetings,
    staffProfiles: activeSession.role === 'admin' ? db.staffProfiles : [],
    auditLogs: activeSession.role === 'admin' ? db.auditLogs.slice(0, 50) : [],
  };
}

export async function localSeedDajeongWorkspace(): Promise<{ ok: boolean }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  if (db.organizations.length > 0) {
    throw new Error('이미 등록된 직능단체가 있습니다.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const monthStart = `${yyyy}-${mm}-01`;
  const midMonthStart = `${yyyy}-${mm}-16`;

  const orgSpecs: Array<{
    name: string;
    category: OrgCategory;
    chairName: string;
    meetingCycle: string;
    description: string;
  }> = [
    {
      name: '다정동 통장협의회',
      category: '통장협의회',
      chairName: '김정수',
      meetingCycle: '매월 둘째·넷째 화요일',
      description: '가온마을 1~12단지 행정 연락 및 복지사각지대 발굴 지원 (기본수당+회의수당 대상)',
    },
    {
      name: '다정동 주민자치회',
      category: '주민자치회',
      chairName: '박미영',
      meetingCycle: '매월 셋째 목요일',
      description: '주민총회 개최, 마을계획 수립 및 자치프로그램 운영 (회의수당 70,000원 대상)',
    },
    {
      name: '다정동 지역사회보장협의체',
      category: '지역사회보장협의체',
      chairName: '이현우',
      meetingCycle: '격월 첫째 수요일',
      description: '위기가구 발굴 및 민관협력 특화사업 추진 (회의수당 70,000원 대상)',
    },
    {
      name: '다정동 새마을협의회',
      category: '새마을협의회',
      chairName: '최동훈',
      meetingCycle: '매월 마지막 금요일',
      description: '다정동 환경정화, 방역봉사 및 계절 나눔 활동 (수당 비대상)',
    },
    {
      name: '다정동 바르게살기위원회',
      category: '바르게살기위원회',
      chairName: '정수진',
      meetingCycle: '분기 1회 정기회의',
      description: '기초질서 캠페인 및 교통안전 봉사활동 (수당 비대상)',
    },
  ];

  const orgMap = new Map<OrgCategory, Organization>();
  for (const spec of orgSpecs) {
    const org: Organization = {
      id: randomId('org'),
      name: spec.name,
      category: spec.category,
      allowanceType: getAllowanceTypeForCategory(spec.category),
      chairName: spec.chairName,
      meetingCycle: spec.meetingCycle,
      description: spec.description,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.organizations.push(org);
    orgMap.set(spec.category, org);
  }

  const tongjang = orgMap.get('통장협의회')!;
  const jachi = orgMap.get('주민자치회')!;
  const bokji = orgMap.get('지역사회보장협의체')!;
  const saemaul = orgMap.get('새마을협의회')!;
  const bareuge = orgMap.get('바르게살기위원회')!;

  const sampleMembers = [
    {
      org: tongjang,
      name: '김정수',
      roleTitle: '협의회장 (1통)',
      zoneCode: '가온마을 1단지',
      initialAppointedDate: `${yyyy - 5}-01-01`,
      termStart: `${yyyy - 1}-01-01`,
      termEnd: addDaysIso(now, 180),
      status: 'active' as MemberStatus,
      note: '정기 재임 중',
      phone: '010-4120-8831',
      address: '세종특별자치시 다정중앙로 42, 102동 1104호',
      bankName: 'NH농협',
      bankAccount: '352-0912-4412-01',
      birthDate: '1968-04-12',
      gender: '남성',
    },
    {
      org: tongjang,
      name: '한서연',
      roleTitle: '통장 (4통)',
      zoneCode: '가온마을 4단지',
      initialAppointedDate: midMonthStart,
      termStart: midMonthStart,
      termEnd: addDaysIso(now, 365),
      status: 'active' as MemberStatus,
      note: '당월 16일 신규 위촉 (기본수당 일할계산·10원 미만 절사 대상)',
      phone: '010-8931-2240',
      address: '세종특별자치시 다정남로 18, 405동 702호',
      bankName: 'KB국민',
      bankAccount: '412-02-881920',
      birthDate: '1976-09-21',
      gender: '여성',
    },
    {
      org: tongjang,
      name: '오민석',
      roleTitle: '통장 (7통)',
      zoneCode: '가온마을 7단지',
      initialAppointedDate: `${yyyy - 4}-01-01`,
      termStart: `${yyyy - 2}-01-01`,
      termEnd: addDaysIso(now, 14),
      status: 'active' as MemberStatus,
      note: '임기 만료 30일 이내 (연임 의사 확인 필요)',
      phone: '010-5502-9104',
      address: '세종특별자치시 다정북로 75, 703동 1501호',
      bankName: '신한은행',
      bankAccount: '110-441-992817',
      birthDate: '1965-11-03',
      gender: '남성',
    },
    {
      org: jachi,
      name: '박미영',
      roleTitle: '자치회장',
      zoneCode: '문화복지분과',
      initialAppointedDate: `${yyyy - 3}-03-01`,
      termStart: `${yyyy - 1}-03-01`,
      termEnd: addDaysIso(now, 240),
      status: 'active' as MemberStatus,
      note: '주민총회 의장',
      phone: '010-7712-3049',
      address: '세종특별자치시 다정중앙로 88, 201동 903호',
      bankName: '하나은행',
      bankAccount: '281-910293-004',
      birthDate: '1972-02-17',
      gender: '여성',
    },
    {
      org: jachi,
      name: '김정수',
      roleTitle: '자치위원',
      zoneCode: '마을계획분과',
      initialAppointedDate: `${yyyy - 3}-03-01`,
      termStart: `${yyyy - 1}-03-01`,
      termEnd: addDaysIso(now, 22),
      status: 'active' as MemberStatus,
      note: '통장협의회 중복가입 점검 필요 · D-22 만료임박',
      phone: '010-4120-8831',
      address: '세종특별자치시 다정중앙로 42, 102동 1104호',
      bankName: 'NH농협',
      bankAccount: '352-0912-4412-01',
      birthDate: '1968-04-12',
      gender: '남성',
    },
    {
      org: bokji,
      name: '이현우',
      roleTitle: '민간위원장',
      zoneCode: '사례관리분과',
      initialAppointedDate: monthStart,
      termStart: monthStart,
      termEnd: addDaysIso(now, 500),
      status: 'active' as MemberStatus,
      note: '당월 신규 위촉',
      phone: '010-3304-7182',
      address: '세종특별자치시 다정서로 33, 508동 401호',
      bankName: '우리은행',
      bankAccount: '1002-551-829102',
      birthDate: '1974-07-08',
      gender: '남성',
    },
    {
      org: bokji,
      name: '윤지혜',
      roleTitle: '위원',
      zoneCode: '자원연계분과',
      initialAppointedDate: `${yyyy - 4}-05-01`,
      termStart: `${yyyy - 2}-05-01`,
      termEnd: addDaysIso(now, -5),
      status: 'expired' as MemberStatus,
      note: '임기 5일 경과 · 해촉 또는 연임 처리 대기',
      phone: '010-6219-4821',
      address: '세종특별자치시 다정남로 62, 604동 1203호',
      bankName: 'IBK기업',
      bankAccount: '010-621948-01-011',
      birthDate: '1980-12-19',
      gender: '여성',
    },
    {
      org: saemaul,
      name: '최동훈',
      roleTitle: '회장',
      zoneCode: '방역봉사반',
      initialAppointedDate: `${yyyy - 3}-02-01`,
      termStart: `${yyyy - 1}-02-01`,
      termEnd: addDaysIso(now, 310),
      status: 'active' as MemberStatus,
      note: '수당 미지급 단체',
      phone: '010-9012-5418',
      address: '세종특별자치시 다정북로 12, 302동 805호',
      bankName: '',
      bankAccount: '',
      birthDate: '1970-06-25',
      gender: '남성',
    },
    {
      org: bareuge,
      name: '윤지혜',
      roleTitle: '총무',
      zoneCode: '교통질서분과',
      initialAppointedDate: `${yyyy - 3}-04-01`,
      termStart: `${yyyy - 1}-04-01`,
      termEnd: addDaysIso(now, 27),
      status: 'active' as MemberStatus,
      note: '지역사회보장협의체 중복가입 확인 · D-27 만료임박',
      phone: '010-6219-4821',
      address: '세종특별자치시 다정남로 62, 604동 1203호',
      bankName: '',
      bankAccount: '',
      birthDate: '1980-12-19',
      gender: '여성',
    },
  ];

  for (const s of sampleMembers) {
    const id = randomId('mem');
    db.members.push({
      id,
      orgId: s.org.id,
      orgName: s.org.name,
      orgCategory: s.org.category,
      name: s.name,
      roleTitle: s.roleTitle,
      zoneCode: s.zoneCode,
      initialAppointedDate: s.initialAppointedDate,
      termStart: s.termStart,
      termEnd: s.termEnd,
      status: s.status,
      dedupKey: await computeLocalDedupKey(s.name, s.birthDate),
      alertSent30d: false,
      note: s.note,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    db.piiByMemberId[id] = {
      memberId: id,
      phoneMasked: maskPhone(s.phone),
      phoneEncrypted: await encryptLocalPii(s.phone),
      addressMasked: maskAddress(s.address),
      addressEncrypted: await encryptLocalPii(s.address),
      bankName: s.bankName,
      bankAccountMasked: maskBankAccount(s.bankAccount),
      bankAccountEncrypted: await encryptLocalPii(s.bankAccount),
      birthDate: s.birthDate,
      genderMasked: '분리보호',
      genderEncrypted: await encryptLocalPii(s.gender),
      updatedAt: nowIso,
    };
  }

  appendLocalAudit(db, activeSession.displayName, activeSession.role, '초기 데이터 생성', '다정동 5개 직능단체·9명 위원 암호화 등록');
  await saveLocalDb(db);
  return { ok: true };
}

export async function localCreateOrganization(input: {
  name: string;
  category: OrgCategory;
  chairName: string;
  meetingCycle: string;
  description: string;
}): Promise<Organization> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) {
    throw new Error('유효한 직능단체 명칭과 구분을 입력해 주세요.');
  }
  const now = new Date().toISOString();
  const org: Organization = {
    id: randomId('org'),
    name,
    category: input.category,
    allowanceType: getAllowanceTypeForCategory(input.category),
    chairName: input.chairName.trim().slice(0, 40),
    meetingCycle: (input.meetingCycle.trim() || '월 1회').slice(0, 60),
    description: input.description.trim().slice(0, 300),
    createdAt: now,
    updatedAt: now,
  };
  db.organizations.push(org);
  appendLocalAudit(db, activeSession.displayName, activeSession.role, '단체 등록', `${org.name} (${org.category})`);
  await saveLocalDb(db);
  return org;
}

export async function localCreateMemberWithPii(input: {
  orgId: string;
  name: string;
  roleTitle: string;
  zoneCode: string;
  initialAppointedDate: string;
  termStart: string;
  termEnd: string;
  note: string;
  phone: string;
  address: string;
  bankName: string;
  bankAccount: string;
  birthDate: string;
  gender: string;
}): Promise<Member> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const org = db.organizations.find((o) => o.id === input.orgId);
  const name = input.name.trim();
  if (!org || !name || !/^\d{4}-\d{2}-\d{2}$/.test(input.termStart) || !/^\d{4}-\d{2}-\d{2}$/.test(input.termEnd)) {
    throw new Error('소속 단체, 성명, 임기 시작/만료일을 정확히 입력해 주세요.');
  }
  const now = new Date().toISOString();
  const id = randomId('mem');
  const birthDate = (input.birthDate || '1975-01-01').trim().slice(0, 10);
  const gender = input.gender === '여성' ? '여성' : input.gender === '남성' ? '남성' : '미지정';
  const initialAppointedDate = /^\d{4}-\d{2}-\d{2}$/.test(input.initialAppointedDate)
    ? input.initialAppointedDate
    : input.termStart;

  const member: Member = {
    id,
    orgId: org.id,
    orgName: org.name,
    orgCategory: org.category,
    name: name.slice(0, 40),
    roleTitle: (input.roleTitle.trim() || '위원').slice(0, 40),
    zoneCode: input.zoneCode.trim().slice(0, 30),
    initialAppointedDate,
    termStart: input.termStart,
    termEnd: input.termEnd,
    status: 'active',
    dedupKey: await computeLocalDedupKey(name, birthDate),
    alertSent30d: false,
    note: input.note.trim().slice(0, 300),
    createdAt: now,
    updatedAt: now,
  };

  db.members.push(member);
  db.piiByMemberId[id] = {
    memberId: id,
    phoneMasked: maskPhone(input.phone),
    phoneEncrypted: await encryptLocalPii(input.phone),
    addressMasked: maskAddress(input.address),
    addressEncrypted: await encryptLocalPii(input.address),
    bankName: input.bankName.trim().slice(0, 40),
    bankAccountMasked: maskBankAccount(input.bankAccount),
    bankAccountEncrypted: await encryptLocalPii(input.bankAccount),
    birthDate,
    genderMasked: '분리보호',
    genderEncrypted: await encryptLocalPii(gender),
    updatedAt: now,
  };

  appendLocalAudit(db, activeSession.displayName, activeSession.role, '위원 등록(암호화)', `${org.name} · ${member.name}`);
  await saveLocalDb(db);
  return member;
}

export async function localUpdateMemberStatusOrTerm(
  memberId: string,
  patch: Partial<
    Pick<Member, 'initialAppointedDate' | 'termStart' | 'termEnd' | 'status' | 'alertSent30d' | 'note'>
  >,
): Promise<Member> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const member = db.members.find((m) => m.id === memberId);
  if (!member) throw new Error('위원 정보를 찾을 수 없습니다.');

  if (patch.initialAppointedDate && /^\d{4}-\d{2}-\d{2}$/.test(patch.initialAppointedDate)) {
    member.initialAppointedDate = patch.initialAppointedDate;
  }
  if (patch.termStart && /^\d{4}-\d{2}-\d{2}$/.test(patch.termStart)) {
    member.termStart = patch.termStart;
  }
  if (patch.termEnd && /^\d{4}-\d{2}-\d{2}$/.test(patch.termEnd)) {
    member.termEnd = patch.termEnd;
  }
  if (patch.status) {
    member.status = patch.status;
  }
  if (typeof patch.alertSent30d === 'boolean') {
    member.alertSent30d = patch.alertSent30d;
  }
  if (typeof patch.note === 'string') {
    member.note = patch.note.slice(0, 300);
  }
  member.updatedAt = new Date().toISOString();

  appendLocalAudit(db, activeSession.displayName, activeSession.role, '위원 정보 변경', `${member.name} (${member.orgName})`);
  await saveLocalDb(db);
  return member;
}

export async function localDeleteMemberRecord(memberId: string): Promise<{ ok: boolean }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const idx = db.members.findIndex((m) => m.id === memberId);
  if (idx === -1) throw new Error('위원 정보를 찾을 수 없습니다.');
  const [removed] = db.members.splice(idx, 1);
  delete db.piiByMemberId[removed.id];
  appendLocalAudit(db, activeSession.displayName, activeSession.role, '위원 삭제', `${removed.name} (${removed.orgName})`);
  await saveLocalDb(db);
  return { ok: true };
}

export async function localFetchMaskedMemberPii(
  memberId: string,
): Promise<{ masked: MaskedMemberPii | null }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const pii = db.piiByMemberId[memberId];
  if (!pii) return { masked: null };
  return {
    masked: {
      phoneMasked: pii.phoneMasked,
      addressMasked: pii.addressMasked,
      bankName: pii.bankName,
      bankAccountMasked: pii.bankAccountMasked,
      birthDateMasked: pii.birthDate ? `${pii.birthDate.slice(0, 4)}-**-**` : '',
      genderMasked: pii.genderMasked || '분리보호',
    },
  };
}

export async function localDecryptMemberPii(
  memberId: string,
): Promise<{ decrypted: DecryptedMemberPii }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const member = db.members.find((m) => m.id === memberId);
  const pii = db.piiByMemberId[memberId];
  if (!member || !pii) throw new Error('개인정보가 등록되어 있지 않습니다.');

  const decrypted: DecryptedMemberPii = {
    phone: await decryptLocalPii(pii.phoneEncrypted),
    address: await decryptLocalPii(pii.addressEncrypted),
    bankName: pii.bankName,
    bankAccount: await decryptLocalPii(pii.bankAccountEncrypted),
    birthDate: pii.birthDate,
    gender: await decryptLocalPii(pii.genderEncrypted),
  };

  appendLocalAudit(
    db,
    activeSession.displayName,
    activeSession.role,
    '개인정보 복호화 열람',
    `${member.orgName} · ${member.name} (성별/연락처/계좌 복호화)`,
  );
  await saveLocalDb(db);
  return { decrypted };
}

export async function localDecryptMemberGenders(): Promise<{ genders: Record<string, string> }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const genders: Record<string, string> = {};
  for (const member of db.members) {
    const pii = db.piiByMemberId[member.id];
    genders[member.id] = pii ? await decryptLocalPii(pii.genderEncrypted) : '미등록';
  }
  appendLocalAudit(
    db,
    activeSession.displayName,
    activeSession.role,
    '성별 개인정보 일괄 복호화 열람',
    `명단 내 ${db.members.length}명 성별 컬럼 복호화 표시`,
  );
  await saveLocalDb(db);
  return { genders };
}

export async function localSaveAllowanceSettlement(input: {
  orgId: string;
  month: string;
  meetingCounts: Record<string, number>;
  paymentMonths?: Record<string, string>;
}): Promise<AllowanceSettlement> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const org = db.organizations.find((o) => o.id === input.orgId);
  if (!org || !/^\d{4}-\d{2}$/.test(input.month)) {
    throw new Error('유효한 단체와 정산 월(YYYY-MM)을 지정해 주세요.');
  }
  if (org.allowanceType !== 'TONGJANG' && org.allowanceType !== 'MEETING_ONLY') {
    throw new Error('통장협의회, 주민자치회, 지역사회보장협의체만 수당 지급이 가능합니다.');
  }
  const activeOrgMembers = db.members.filter((m) => m.orgId === org.id && m.status !== 'dismissed');
  const items = activeOrgMembers.map((m) =>
    calculateMemberAllowance(
      m,
      org.allowanceType,
      input.month,
      Number(input.meetingCounts[m.id] ?? (org.allowanceType === 'TONGJANG' ? 2 : 1)),
      input.paymentMonths?.[m.id] ?? '',
    ),
  );
  const totalAmount = items.reduce((sum, i) => sum + i.totalAllowance, 0);
  const now = new Date().toISOString();
  const settlement: AllowanceSettlement = {
    id: randomId('stl'),
    month: input.month,
    orgId: org.id,
    orgName: org.name,
    allowanceType: org.allowanceType,
    totalAmount,
    memberCount: items.length,
    status: 'confirmed',
    items,
    createdAt: now,
    updatedAt: now,
  };
  db.settlements.unshift(settlement);
  appendLocalAudit(
    db,
    activeSession.displayName,
    activeSession.role,
    '수당 정산 확정',
    `${input.month} · ${org.name} (${totalAmount.toLocaleString('ko-KR')}원)`,
  );
  await saveLocalDb(db);
  return settlement;
}

export async function localSaveMeetingNotice(input: {
  orgId: string;
  noticeType: NoticeType;
  docNumber?: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  officialDocText: string;
  smsText: string;
}): Promise<MeetingNotice> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertStaffOrAdmin();
  const org = db.organizations.find((o) => o.id === input.orgId);
  if (!org) throw new Error('대상 단체를 선택해 주세요.');
  const now = new Date().toISOString();
  const record: MeetingNotice = {
    id: randomId('mtg'),
    orgId: org.id,
    orgName: org.name,
    noticeType: input.noticeType,
    docNumber: (input.docNumber ?? '').slice(0, 40),
    title: input.title.slice(0, 120),
    meetingDateTime: input.meetingDateTime.slice(0, 60),
    location: input.location.slice(0, 120),
    agenda: input.agenda.slice(0, 600),
    officialDocText: input.officialDocText.slice(0, 4000),
    smsText: input.smsText.slice(0, 1000),
    createdAt: now,
    updatedAt: now,
  };
  db.meetings.unshift(record);
  appendLocalAudit(db, activeSession.displayName, activeSession.role, '공문·문자 생성 저장', `${org.name} · ${record.title}`);
  await saveLocalDb(db);
  return record;
}

export async function localUpsertStaffRole(input: {
  phone: string;
  displayName: string;
  department: string;
  role: RbacRole;
}): Promise<{ ok: boolean }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertAdmin();
  const phone = input.phone.trim().slice(0, 24);
  const displayName = input.displayName.trim().slice(0, 60);
  const department = input.department.trim().slice(0, 80);
  const phoneDigits = phone.replace(/\D/g, '');
  if (!phone || phoneDigits.length < 7 || phoneDigits.length > 13 || !/^[0-9+\-\s()]+$/.test(phone) || !displayName) {
    throw new Error('전화번호(숫자 7~13자리), 성명, 역할을 정확히 입력해 주세요.');
  }
  const now = new Date().toISOString();
  const existing = db.staffProfiles.find((s) => s.phone.replace(/\D/g, '') === phoneDigits);
  if (existing) {
    if (existing.role === 'admin' && input.role !== 'admin') {
      const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
      if (adminCount <= 1) throw new Error('최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.');
    }
    existing.phone = phone;
    existing.displayName = displayName;
    existing.department = department || existing.department;
    existing.role = input.role;
    existing.updatedAt = now;
    if (existing.uid === activeSession.uid) {
      activeSession = {
        ...activeSession,
        displayName: existing.displayName,
        department: existing.department,
        role: existing.role,
      };
    }
  } else {
    db.staffProfiles.push({
      uid: randomId('staff'),
      phone,
      displayName,
      department: department || '세종시 다정동 행정복지센터',
      role: input.role,
      approved: true,
      createdAt: now,
      updatedAt: now,
    });
  }
  appendLocalAudit(
    db,
    activeSession.displayName,
    activeSession.role,
    existing ? '담당 직원 권한 변경' : '담당 직원 등록',
    `${displayName}(${phone}) -> ${input.role}`,
  );
  await saveLocalDb(db);
  return { ok: true };
}

export async function localUpdateStaffProfile(
  uid: string,
  input: {
    phone: string;
    displayName: string;
    department: string;
    role: RbacRole;
  },
): Promise<StaffProfile> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertAdmin();
  const target = db.staffProfiles.find((s) => s.uid === uid);
  if (!target) throw new Error('해당 담당 직원을 찾을 수 없습니다.');

  const phone = input.phone.trim().slice(0, 24);
  const displayName = input.displayName.trim().slice(0, 60);
  const department = input.department.trim().slice(0, 80);
  const phoneDigits = phone.replace(/\D/g, '');
  if (!phone || phoneDigits.length < 7 || phoneDigits.length > 13 || !/^[0-9+\-\s()]+$/.test(phone) || !displayName) {
    throw new Error('전화번호(숫자 7~13자리), 성명, 역할을 정확히 입력해 주세요.');
  }
  const duplicate = db.staffProfiles.find(
    (s) => s.uid !== uid && s.phone.replace(/\D/g, '') === phoneDigits,
  );
  if (duplicate) {
    throw new Error(`이미 등록된 전화번호입니다 (${duplicate.displayName}).`);
  }
  if (target.role === 'admin' && input.role !== 'admin') {
    const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
    if (adminCount <= 1) throw new Error('최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.');
  }
  target.phone = phone;
  target.displayName = displayName;
  target.department = department || target.department || '세종시 다정동 행정복지센터';
  target.role = input.role;
  target.updatedAt = new Date().toISOString();

  if (target.uid === activeSession.uid) {
    activeSession = {
      ...activeSession,
      displayName: target.displayName,
      department: target.department,
      role: target.role,
    };
  }
  appendLocalAudit(db, activeSession.displayName, activeSession.role, '담당 직원 정보 수정', `${target.displayName}(${target.phone}) · ${target.role}`);
  await saveLocalDb(db);
  return { ...target };
}

export async function localDeleteStaffProfile(uid: string): Promise<{ ok: boolean }> {
  const db = await readLocalDb();
  assertUnlocked(db);
  assertAdmin();
  const index = db.staffProfiles.findIndex((s) => s.uid === uid);
  if (index === -1) throw new Error('해당 담당 직원을 찾을 수 없습니다.');
  const target = db.staffProfiles[index];
  if (target.uid === activeSession.uid) {
    throw new Error('현재 접속 중인 본인 계정은 삭제할 수 없습니다.');
  }
  if (target.role === 'admin') {
    const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
    if (adminCount <= 1) throw new Error('최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.');
  }
  db.staffProfiles.splice(index, 1);
  appendLocalAudit(db, activeSession.displayName, activeSession.role, '담당 직원 삭제', `${target.displayName}(${target.phone}) · ${target.role}`);
  await saveLocalDb(db);
  return { ok: true };
}
