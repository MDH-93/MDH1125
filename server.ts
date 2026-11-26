import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

type OrgCategory =
  | '통장협의회'
  | '주민자치회'
  | '지역사회보장협의체'
  | '새마을협의회'
  | '새마을부녀회'
  | '바르게살기위원회'
  | '체육회'
  | '자율방재단'
  | '기타직능단체';

type AllowanceType = 'TONGJANG' | 'MEETING_ONLY' | 'NONE';
type RbacRole = 'admin' | 'staff' | 'viewer';
type MemberStatus = 'active' | 'dismissed' | 'expired';
type NoticeType = '정기회의' | '임시회의' | '지역행사' | '임기만료안내';

interface OrganizationRecord {
  id: string;
  name: string;
  category: OrgCategory;
  allowanceType: AllowanceType;
  chairName: string;
  meetingCycle: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

interface MemberRecord {
  id: string;
  orgId: string;
  orgName: string;
  orgCategory: OrgCategory | string;
  name: string;
  roleTitle: string;
  zoneCode: string;
  initialAppointedDate: string;
  termStart: string;
  termEnd: string;
  status: MemberStatus;
  dedupKey: string;
  alertSent30d: boolean;
  note: string;
  createdAt: string;
  updatedAt: string;
}

interface MemberPiiRecord {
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

interface SettlementItemRecord {
  memberId: string;
  memberName: string;
  roleTitle: string;
  paymentMonth: string;
  activeDays: number;
  totalDaysInMonth: number;
  baseAllowance: number;
  meetingCount: number;
  meetingAllowance: number;
  totalAllowance: number;
}

interface SettlementRecord {
  id: string;
  month: string;
  orgId: string;
  orgName: string;
  allowanceType: 'TONGJANG' | 'MEETING_ONLY';
  totalAmount: number;
  memberCount: number;
  status: 'draft' | 'confirmed';
  items: SettlementItemRecord[];
  createdAt: string;
  updatedAt: string;
}

interface MeetingNoticeRecord {
  id: string;
  orgId: string;
  orgName: string;
  noticeType: NoticeType;
  docNumber: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  officialDocText: string;
  smsText: string;
  createdAt: string;
  updatedAt: string;
}

interface StaffProfileRecord {
  uid: string;
  phone: string;
  displayName: string;
  department: string;
  role: RbacRole;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

interface AuditLogRecord {
  id: string;
  actorName: string;
  actorRole: RbacRole;
  action: string;
  targetSummary: string;
  createdAt: string;
}

interface DatabaseState {
  pinSalt: string;
  pinHash: string;
  organizations: OrganizationRecord[];
  members: MemberRecord[];
  piiByMemberId: Record<string, MemberPiiRecord>;
  settlements: SettlementRecord[];
  meetings: MeetingNoticeRecord[];
  staffProfiles: StaffProfileRecord[];
  auditLogs: AuditLogRecord[];
}

interface SessionPayload {
  uid: string;
  displayName: string;
  department: string;
  role: RbacRole;
  locked: boolean;
  iat: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const KEYS_FILE = path.join(DATA_DIR, '.keys.json');
const DB_FILE = path.join(DATA_DIR, 'dajeong_db.json');
const SESSION_COOKIE = 'dajeong_session';

const ORG_CATEGORIES = new Set<OrgCategory>([
  '통장협의회',
  '주민자치회',
  '지역사회보장협의체',
  '새마을협의회',
  '새마을부녀회',
  '바르게살기위원회',
  '체육회',
  '자율방재단',
  '기타직능단체',
]);

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadServerKeys(): { sessionSecret: string; piiKey: Buffer } {
  ensureDataDir();
  let sessionSecret = process.env.SESSION_SECRET || '';
  let piiHex = process.env.PII_MASTER_KEY || '';

  if ((!sessionSecret || !piiHex) && fs.existsSync(KEYS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8')) as {
        sessionSecret?: string;
        piiHex?: string;
      };
      sessionSecret = sessionSecret || parsed.sessionSecret || '';
      piiHex = piiHex || parsed.piiHex || '';
    } catch {
      // Regenerate below
    }
  }

  if (!sessionSecret || !piiHex) {
    sessionSecret = sessionSecret || crypto.randomBytes(32).toString('hex');
    piiHex = piiHex || crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(KEYS_FILE, JSON.stringify({ sessionSecret, piiHex }, null, 2), {
      mode: 0o600,
    });
  }

  const piiKey = crypto.createHash('sha256').update(piiHex).digest();
  return { sessionSecret, piiKey };
}

const { sessionSecret, piiKey } = loadServerKeys();

function createInitialDb(): DatabaseState {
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
        id: `log_${crypto.randomBytes(6).toString('hex')}`,
        actorName: '시스템 보안 엔진',
        actorRole: 'admin',
        action: '보안 데이터베이스 초기화',
        targetSummary: 'AES-256-GCM 개인정보 격리 저장소 및 RBAC 엔진 가동',
        createdAt: now,
      },
    ],
  };
}

let dbCache: DatabaseState | null = null;

function readDb(): DatabaseState {
  if (dbCache) return dbCache;
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    dbCache = createInitialDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), { mode: 0o600 });
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    dbCache = JSON.parse(raw) as DatabaseState;
    for (const m of dbCache.members) {
      if (!m.initialAppointedDate) {
        m.initialAppointedDate = m.termStart;
      }
    }
    for (const pii of Object.values(dbCache.piiByMemberId)) {
      if (!pii.genderMasked) {
        pii.genderMasked = '분리보호';
      }
      if (!pii.genderEncrypted) {
        pii.genderEncrypted = encryptPii('미상');
      }
    }
    let migratedStaff = false;
    const legacyPhoneMap: Record<string, string> = {
      'DJ-2026-001': '044-301-6814',
      'DJ-2026-002': '044-301-6815',
      'DJ-2026-003': '044-301-6816',
    };
    for (const sp of dbCache.staffProfiles as Array<StaffProfileRecord & { staffCode?: string }>) {
      if (!sp.phone) {
        sp.phone = (sp.staffCode && legacyPhoneMap[sp.staffCode]) || sp.staffCode || '044-301-6800';
        migratedStaff = true;
      }
      if ('staffCode' in sp) {
        delete sp.staffCode;
        migratedStaff = true;
      }
    }
    for (const stl of dbCache.settlements) {
      for (const item of stl.items) {
        if (!item.paymentMonth) {
          item.paymentMonth = stl.month;
          migratedStaff = true;
        }
      }
    }
    if (migratedStaff) {
      fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), { mode: 0o600 });
    }
    return dbCache;
  } catch {
    dbCache = createInitialDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), { mode: 0o600 });
    return dbCache;
  }
}

function saveDb(next: DatabaseState): void {
  ensureDataDir();
  dbCache = next;
  fs.writeFileSync(DB_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
}

function encryptPii(plaintext: string): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', piiKey, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]).toString('base64');
  return `aes256gcm:${payload}`;
}

function decryptPii(ciphertext: string): string {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('aes256gcm:')) return ciphertext;
  try {
    const raw = Buffer.from(ciphertext.slice('aes256gcm:'.length), 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const body = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', piiKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return '[복호화 오류]';
  }
}

function computeDedupKey(name: string, birthDate: string): string {
  const normalized = `${name.trim().replace(/\s+/g, '')}::${(birthDate || '1970-01-01').trim()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 11) return `${digits.slice(0, 3)}-****-${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 3)}-***-${digits.slice(6)}`;
  return clean.slice(0, 3) + '****' + clean.slice(-2);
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

function signSession(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySession(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function setSessionCookie(res: Response, req: Request, payload: SessionPayload): void {
  const token = signSession(payload);
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Max-Age=604800',
  ];
  if (isSecure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function hashPin(pin: string, salt: string): string {
  return crypto.scryptSync(pin, salt, 32).toString('hex');
}

function appendAudit(db: DatabaseState, actorName: string, actorRole: RbacRole, action: string, targetSummary: string): void {
  db.auditLogs.unshift({
    id: `log_${crypto.randomBytes(6).toString('hex')}`,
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

function getAllowanceTypeForCategory(category: OrgCategory): AllowanceType {
  if (category === '통장협의회') return 'TONGJANG';
  if (category === '주민자치회' || category === '지역사회보장협의체') return 'MEETING_ONLY';
  return 'NONE';
}

function calculateMemberAllowanceServer(
  member: MemberRecord,
  allowanceType: AllowanceType,
  yearMonth: string,
  rawMeetingCount: number,
  paymentMonth?: string,
): SettlementItemRecord {
  const [yearStr, monthStr] = yearMonth.split('-');
  const totalDaysInMonth = new Date(Number(yearStr), Number(monthStr), 0).getDate() || 30;
  const monthStart = new Date(`${yearMonth}-01T00:00:00`);
  const monthEnd = new Date(`${yearMonth}-${String(totalDaysInMonth).padStart(2, '0')}T00:00:00`);
  const start = new Date(`${member.termStart}T00:00:00`);
  const end = new Date(`${member.termEnd}T00:00:00`);
  const effectiveStart = start > monthStart ? start : monthStart;
  const effectiveEnd = end < monthEnd ? end : monthEnd;
  const activeDays =
    effectiveEnd < effectiveStart
      ? 0
      : Math.max(
          0,
          Math.min(
            totalDaysInMonth,
            Math.round((effectiveEnd.getTime() - effectiveStart.getTime()) / 86400000) + 1,
          ),
        );

  const cleanMeetings = Math.max(0, Math.floor(rawMeetingCount));
  const resolvedPaymentMonth =
    paymentMonth && /^\d{4}-\d{2}$/.test(paymentMonth) ? paymentMonth : yearMonth;

  if (allowanceType === 'TONGJANG') {
    const rawBase = activeDays > 0 ? 400000 * (activeDays / totalDaysInMonth) : 0;
    const baseAllowance = rawBase > 0 ? Math.floor(rawBase / 10) * 10 : 0;
    const cappedMeetings = activeDays > 0 ? Math.min(cleanMeetings, 2) : 0;
    const meetingAllowance = cappedMeetings * 20000;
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
    const meetingAllowance = validMeetings * 70000;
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

interface AuthedRequest extends Request {
  session?: SessionPayload;
}

function attachSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const db = readDb();
  const cookies = parseCookies(req.headers.cookie);
  let session = verifySession(cookies[SESSION_COOKIE]);
  if (!session) {
    session = {
      uid: 'dajeong_admin_01',
      displayName: '다정동 직능단체 담당자',
      department: '세종시 다정동 행정복지센터 민원행정팀',
      role: 'admin',
      locked: Boolean(db.pinHash),
      iat: Date.now(),
    };
    setSessionCookie(res, req, session);
  }
  req.session = session;
  next();
}

function requireUnlocked(req: AuthedRequest, res: Response, next: NextFunction): void {
  const db = readDb();
  if (db.pinHash && req.session?.locked) {
    res.status(401).json({ error: '보안 PIN 잠금 해제가 필요합니다.' });
    return;
  }
  next();
}

function requireStaffOrAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.session || req.session.role === 'viewer') {
    res.status(403).json({ error: '열람자(Viewer) 권한에서는 이 작업을 수행할 수 없습니다.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.session || req.session.role !== 'admin') {
    res.status(403).json({ error: '관리자(Admin) 권한이 필요합니다.' });
    return;
  }
  next();
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate.getTime() + offsetDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function verifySameOriginMutation(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    next();
    return;
  }
  const originHeader = req.headers.origin;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (originHeader && hostHeader) {
    try {
      const originHost = new URL(originHeader).host;
      if (originHost === hostHeader) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
  }
  res.status(403).json({ error: '허용되지 않은 교차 출처 요청입니다.' });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', verifySameOriginMutation, attachSession);

  // --- Session & PIN Security Routes ---
  app.get('/api/session', (req: AuthedRequest, res: Response) => {
    const db = readDb();
    res.json({
      uid: req.session!.uid,
      displayName: req.session!.displayName,
      department: req.session!.department,
      role: req.session!.role,
      pinEnabled: Boolean(db.pinHash),
      locked: Boolean(db.pinHash && req.session!.locked),
    });
  });

  app.post('/api/session/role', requireUnlocked, (req: AuthedRequest, res: Response) => {
    const role = String(req.body?.role ?? '') as RbacRole;
    if (role !== 'admin' && role !== 'staff' && role !== 'viewer') {
      res.status(400).json({ error: '유효하지 않은 RBAC 역할입니다.' });
      return;
    }
    const db = readDb();
    const matchedProfile = db.staffProfiles.find((s) => s.role === role);
    const nextSession: SessionPayload = {
      uid: matchedProfile?.uid ?? req.session!.uid,
      displayName: matchedProfile?.displayName ?? req.session!.displayName,
      department: matchedProfile?.department ?? req.session!.department,
      role,
      locked: false,
      iat: Date.now(),
    };
    appendAudit(db, nextSession.displayName, role, 'RBAC 역할 전환', `활성 권한 -> ${role.toUpperCase()}`);
    saveDb(db);
    setSessionCookie(res, req, nextSession);
    res.json({
      ...nextSession,
      pinEnabled: Boolean(db.pinHash),
    });
  });

  app.post('/api/session/pin', (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const action = String(req.body?.action ?? '');
    const pin = String(req.body?.pin ?? '').trim();

    if (action === 'lock') {
      if (!db.pinHash) {
        res.status(400).json({ error: '먼저 보안 PIN을 설정해 주세요.' });
        return;
      }
      const next = { ...req.session!, locked: true };
      setSessionCookie(res, req, next);
      res.json({ locked: true, pinEnabled: true });
      return;
    }

    if (action === 'unlock') {
      if (!db.pinHash) {
        const next = { ...req.session!, locked: false };
        setSessionCookie(res, req, next);
        res.json({ locked: false, pinEnabled: false });
        return;
      }
      const candidate = Buffer.from(hashPin(pin, db.pinSalt), 'hex');
      const stored = Buffer.from(db.pinHash, 'hex');
      if (candidate.length !== stored.length || !crypto.timingSafeEqual(candidate, stored)) {
        res.status(401).json({ error: '보안 PIN이 일치하지 않습니다.' });
        return;
      }
      const next = { ...req.session!, locked: false };
      appendAudit(db, next.displayName, next.role, '보안 PIN 잠금 해제', '세션 인증 완료');
      saveDb(db);
      setSessionCookie(res, req, next);
      res.json({ locked: false, pinEnabled: true });
      return;
    }

    if (action === 'set') {
      if (req.session!.role !== 'admin' || (db.pinHash && req.session!.locked)) {
        res.status(403).json({ error: '관리자(Admin) 잠금 해제 상태에서만 PIN을 변경할 수 있습니다.' });
        return;
      }
      if (!/^\d{4,8}$/.test(pin)) {
        res.status(400).json({ error: '보안 PIN은 4~8자리 숫자여야 합니다.' });
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      db.pinSalt = salt;
      db.pinHash = hashPin(pin, salt);
      appendAudit(db, req.session!.displayName, req.session!.role, '보안 PIN 설정', '사내 4~8자리 보안 PIN 활성화');
      saveDb(db);
      const next = { ...req.session!, locked: false };
      setSessionCookie(res, req, next);
      res.json({ locked: false, pinEnabled: true });
      return;
    }

    if (action === 'disable') {
      if (req.session!.role !== 'admin' || req.session!.locked) {
        res.status(403).json({ error: '관리자 권한으로 잠금 해제 후 PIN을 비활성화할 수 있습니다.' });
        return;
      }
      db.pinSalt = '';
      db.pinHash = '';
      appendAudit(db, req.session!.displayName, req.session!.role, '보안 PIN 해제', 'PIN 잠금 비활성화');
      saveDb(db);
      res.json({ locked: false, pinEnabled: false });
      return;
    }

    res.status(400).json({ error: '잘못된 PIN 요청입니다.' });
  });

  // --- Workspace Read ---
  app.get('/api/workspace', requireUnlocked, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    res.json({
      organizations: db.organizations,
      members: db.members,
      settlements: db.settlements,
      meetings: db.meetings,
      staffProfiles: req.session!.role === 'admin' ? db.staffProfiles : [],
      auditLogs: req.session!.role === 'admin' ? db.auditLogs.slice(0, 50) : [],
    });
  });

  // --- Seed Dajeong-dong Standard Sample Data ---
  app.post('/api/seed', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    if (db.organizations.length > 0) {
      res.status(400).json({ error: '이미 등록된 직능단체가 있습니다.' });
      return;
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

    const orgMap = new Map<OrgCategory, OrganizationRecord>();
    for (const spec of orgSpecs) {
      const org: OrganizationRecord = {
        id: `org_${crypto.randomBytes(5).toString('hex')}`,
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
      const id = `mem_${crypto.randomBytes(5).toString('hex')}`;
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
        dedupKey: computeDedupKey(s.name, s.birthDate),
        alertSent30d: false,
        note: s.note,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      db.piiByMemberId[id] = {
        memberId: id,
        phoneMasked: maskPhone(s.phone),
        phoneEncrypted: encryptPii(s.phone),
        addressMasked: maskAddress(s.address),
        addressEncrypted: encryptPii(s.address),
        bankName: s.bankName,
        bankAccountMasked: maskBankAccount(s.bankAccount),
        bankAccountEncrypted: encryptPii(s.bankAccount),
        birthDate: s.birthDate,
        genderMasked: '분리보호',
        genderEncrypted: encryptPii(s.gender),
        updatedAt: nowIso,
      };
    }

    appendAudit(db, req.session!.displayName, req.session!.role, '초기 데이터 생성', '다정동 5개 직능단체·9명 위원 암호화 등록');
    saveDb(db);
    res.json({ ok: true });
  });

  // --- Organizations ---
  app.post('/api/organizations', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name ?? '').trim();
    const category = String(req.body?.category ?? '') as OrgCategory;
    if (name.length < 2 || name.length > 80 || !ORG_CATEGORIES.has(category)) {
      res.status(400).json({ error: '유효한 직능단체 명칭과 구분을 입력해 주세요.' });
      return;
    }
    const db = readDb();
    const now = new Date().toISOString();
    const org: OrganizationRecord = {
      id: `org_${crypto.randomBytes(5).toString('hex')}`,
      name,
      category,
      allowanceType: getAllowanceTypeForCategory(category),
      chairName: String(req.body?.chairName ?? '').trim().slice(0, 40),
      meetingCycle: (String(req.body?.meetingCycle ?? '').trim() || '월 1회').slice(0, 60),
      description: String(req.body?.description ?? '').trim().slice(0, 300),
      createdAt: now,
      updatedAt: now,
    };
    db.organizations.push(org);
    appendAudit(db, req.session!.displayName, req.session!.role, '단체 등록', `${org.name} (${org.category})`);
    saveDb(db);
    res.status(201).json(org);
  });

  // --- Members + Isolated Encrypted PII ---
  app.post('/api/members', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const orgId = String(req.body?.orgId ?? '');
    const org = db.organizations.find((o) => o.id === orgId);
    const name = String(req.body?.name ?? '').trim();
    const termStart = String(req.body?.termStart ?? '');
    const termEnd = String(req.body?.termEnd ?? '');
    const rawInitial = String(req.body?.initialAppointedDate ?? '').trim();
    const initialAppointedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawInitial) ? rawInitial : termStart;

    if (!org || !name || !/^\d{4}-\d{2}-\d{2}$/.test(termStart) || !/^\d{4}-\d{2}-\d{2}$/.test(termEnd)) {
      res.status(400).json({ error: '소속 단체, 성명, 임기 시작/만료일을 정확히 입력해 주세요.' });
      return;
    }

    const now = new Date().toISOString();
    const id = `mem_${crypto.randomBytes(5).toString('hex')}`;
    const birthDate = String(req.body?.birthDate ?? '1975-01-01').trim().slice(0, 10);
    const rawGender = String(req.body?.gender ?? '남성').trim();
    const gender = rawGender === '여성' ? '여성' : rawGender === '남성' ? '남성' : '미지정';
    const phone = String(req.body?.phone ?? '');
    const address = String(req.body?.address ?? '');
    const bankName = String(req.body?.bankName ?? '').trim().slice(0, 40);
    const bankAccount = String(req.body?.bankAccount ?? '');

    const member: MemberRecord = {
      id,
      orgId: org.id,
      orgName: org.name,
      orgCategory: org.category,
      name: name.slice(0, 40),
      roleTitle: (String(req.body?.roleTitle ?? '').trim() || '위원').slice(0, 40),
      zoneCode: String(req.body?.zoneCode ?? '').trim().slice(0, 30),
      initialAppointedDate,
      termStart,
      termEnd,
      status: 'active',
      dedupKey: computeDedupKey(name, birthDate),
      alertSent30d: false,
      note: String(req.body?.note ?? '').trim().slice(0, 300),
      createdAt: now,
      updatedAt: now,
    };

    db.members.push(member);
    db.piiByMemberId[id] = {
      memberId: id,
      phoneMasked: maskPhone(phone),
      phoneEncrypted: encryptPii(phone),
      addressMasked: maskAddress(address),
      addressEncrypted: encryptPii(address),
      bankName,
      bankAccountMasked: maskBankAccount(bankAccount),
      bankAccountEncrypted: encryptPii(bankAccount),
      birthDate,
      genderMasked: '분리보호',
      genderEncrypted: encryptPii(gender),
      updatedAt: now,
    };

    appendAudit(db, req.session!.displayName, req.session!.role, '위원 등록(암호화)', `${org.name} · ${member.name}`);
    saveDb(db);
    res.status(201).json(member);
  });

  app.patch('/api/members/:id', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const member = db.members.find((m) => m.id === req.params.id);
    if (!member) {
      res.status(404).json({ error: '위원 정보를 찾을 수 없습니다.' });
      return;
    }

    if (typeof req.body?.initialAppointedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.initialAppointedDate)) {
      member.initialAppointedDate = req.body.initialAppointedDate;
    }
    if (typeof req.body?.termEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.termEnd)) {
      member.termEnd = req.body.termEnd;
    }
    if (typeof req.body?.termStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.termStart)) {
      member.termStart = req.body.termStart;
    }
    if (req.body?.status === 'active' || req.body?.status === 'dismissed' || req.body?.status === 'expired') {
      member.status = req.body.status;
    }
    if (typeof req.body?.alertSent30d === 'boolean') {
      member.alertSent30d = req.body.alertSent30d;
    }
    if (typeof req.body?.note === 'string') {
      member.note = req.body.note.slice(0, 300);
    }
    member.updatedAt = new Date().toISOString();

    appendAudit(db, req.session!.displayName, req.session!.role, '위원 정보 변경', `${member.name} (${member.orgName})`);
    saveDb(db);
    res.json(member);
  });

  app.delete('/api/members/:id', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const idx = db.members.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: '위원 정보를 찾을 수 없습니다.' });
      return;
    }
    const [removed] = db.members.splice(idx, 1);
    delete db.piiByMemberId[removed.id];
    appendAudit(db, req.session!.displayName, req.session!.role, '위원 삭제', `${removed.name} (${removed.orgName})`);
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/members/pii/decrypt-gender', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const genders: Record<string, string> = {};
    for (const member of db.members) {
      const pii = db.piiByMemberId[member.id];
      genders[member.id] = pii ? decryptPii(pii.genderEncrypted) : '미등록';
    }
    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      '성별 개인정보 일괄 복호화 열람',
      `명단 내 ${db.members.length}명 성별 컬럼 복호화 표시`,
    );
    saveDb(db);
    res.json({ genders });
  });

  app.get('/api/members/:id/pii', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const pii = db.piiByMemberId[req.params.id];
    if (!pii) {
      res.json({ masked: null });
      return;
    }
    res.json({
      masked: {
        phoneMasked: pii.phoneMasked,
        addressMasked: pii.addressMasked,
        bankName: pii.bankName,
        bankAccountMasked: pii.bankAccountMasked,
        birthDateMasked: pii.birthDate ? `${pii.birthDate.slice(0, 4)}-**-**` : '',
        genderMasked: pii.genderMasked || '분리보호',
      },
    });
  });

  app.post('/api/members/:id/pii/decrypt', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const member = db.members.find((m) => m.id === req.params.id);
    const pii = db.piiByMemberId[req.params.id];
    if (!member || !pii) {
      res.status(404).json({ error: '개인정보가 등록되어 있지 않습니다.' });
      return;
    }

    const decrypted = {
      phone: decryptPii(pii.phoneEncrypted),
      address: decryptPii(pii.addressEncrypted),
      bankName: pii.bankName,
      bankAccount: decryptPii(pii.bankAccountEncrypted),
      birthDate: pii.birthDate,
      gender: decryptPii(pii.genderEncrypted),
    };

    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      '개인정보 복호화 열람',
      `${member.orgName} · ${member.name} (성별/연락처/계좌 복호화)`,
    );
    saveDb(db);
    res.json({ decrypted });
  });

  // --- Allowance Settlement ---
  app.post('/api/settlements', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const orgId = String(req.body?.orgId ?? '');
    const month = String(req.body?.month ?? '');
    const meetingCounts = (req.body?.meetingCounts ?? {}) as Record<string, number>;
    const paymentMonths = (req.body?.paymentMonths ?? {}) as Record<string, string>;

    const org = db.organizations.find((o) => o.id === orgId);
    if (!org || !/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: '유효한 단체와 정산 월(YYYY-MM)을 지정해 주세요.' });
      return;
    }

    if (org.allowanceType !== 'TONGJANG' && org.allowanceType !== 'MEETING_ONLY') {
      res.status(400).json({ error: '통장협의회, 주민자치회, 지역사회보장협의체만 수당 지급이 가능합니다.' });
      return;
    }

    const activeOrgMembers = db.members.filter((m) => m.orgId === org.id && m.status !== 'dismissed');
    const items = activeOrgMembers.map((m) =>
      calculateMemberAllowanceServer(
        m,
        org.allowanceType,
        month,
        Number(meetingCounts[m.id] ?? (org.allowanceType === 'TONGJANG' ? 2 : 1)),
        String(paymentMonths[m.id] ?? ''),
      ),
    );
    const totalAmount = items.reduce((sum, i) => sum + i.totalAllowance, 0);
    const now = new Date().toISOString();

    const settlement: SettlementRecord = {
      id: `stl_${crypto.randomBytes(5).toString('hex')}`,
      month,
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
    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      '수당 정산 확정',
      `${month} · ${org.name} (${totalAmount.toLocaleString('ko-KR')}원)`,
    );
    saveDb(db);
    res.status(201).json(settlement);
  });

  // --- Meetings / Official Notice & SMS ---
  app.post('/api/meetings', requireUnlocked, requireStaffOrAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const orgId = String(req.body?.orgId ?? '');
    const org = db.organizations.find((o) => o.id === orgId);
    if (!org) {
      res.status(400).json({ error: '대상 단체를 선택해 주세요.' });
      return;
    }

    const now = new Date().toISOString();
    const record: MeetingNoticeRecord = {
      id: `mtg_${crypto.randomBytes(5).toString('hex')}`,
      orgId: org.id,
      orgName: org.name,
      noticeType: (String(req.body?.noticeType ?? '정기회의') as NoticeType),
      docNumber: String(req.body?.docNumber ?? '').slice(0, 40),
      title: String(req.body?.title ?? '').slice(0, 120),
      meetingDateTime: String(req.body?.meetingDateTime ?? '').slice(0, 60),
      location: String(req.body?.location ?? '').slice(0, 120),
      agenda: String(req.body?.agenda ?? '').slice(0, 600),
      officialDocText: String(req.body?.officialDocText ?? '').slice(0, 4000),
      smsText: String(req.body?.smsText ?? '').slice(0, 1000),
      createdAt: now,
      updatedAt: now,
    };

    db.meetings.unshift(record);
    appendAudit(db, req.session!.displayName, req.session!.role, '공문·문자 생성 저장', `${org.name} · ${record.title}`);
    saveDb(db);
    res.status(201).json(record);
  });

  // --- Staff RBAC Management (Admin Only) ---
  app.post('/api/staff', requireUnlocked, requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const phone = String(req.body?.phone ?? '').trim().slice(0, 24);
    const displayName = String(req.body?.displayName ?? '').trim().slice(0, 60);
    const department = String(req.body?.department ?? '').trim().slice(0, 80);
    const role = String(req.body?.role ?? 'viewer') as RbacRole;

    const phoneDigits = phone.replace(/\D/g, '');
    if (
      !phone ||
      phoneDigits.length < 7 ||
      phoneDigits.length > 13 ||
      !/^[0-9+\-\s()]+$/.test(phone) ||
      !displayName ||
      (role !== 'admin' && role !== 'staff' && role !== 'viewer')
    ) {
      res.status(400).json({ error: '전화번호(숫자 7~13자리), 성명, 역할을 정확히 입력해 주세요.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = db.staffProfiles.find((s) => s.phone.replace(/\D/g, '') === phoneDigits);
    if (existing) {
      if (existing.role === 'admin' && role !== 'admin') {
        const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
        if (adminCount <= 1) {
          res.status(400).json({ error: '최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.' });
          return;
        }
      }
      existing.phone = phone;
      existing.displayName = displayName;
      existing.department = department || existing.department;
      existing.role = role;
      existing.updatedAt = now;
      if (existing.uid === req.session!.uid) {
        const nextSession: SessionPayload = {
          ...req.session!,
          displayName: existing.displayName,
          department: existing.department,
          role: existing.role,
          iat: Date.now(),
        };
        setSessionCookie(res, req, nextSession);
      }
    } else {
      db.staffProfiles.push({
        uid: `staff_${crypto.randomBytes(5).toString('hex')}`,
        phone,
        displayName,
        department: department || '세종시 다정동 행정복지센터',
        role,
        approved: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      existing ? '담당 직원 권한 변경' : '담당 직원 등록',
      `${displayName}(${phone}) -> ${role}`,
    );
    saveDb(db);
    res.json({ ok: true });
  });

  app.patch('/api/staff/:uid', requireUnlocked, requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const uid = String(req.params.uid ?? '');
    const target = db.staffProfiles.find((s) => s.uid === uid);
    if (!target) {
      res.status(404).json({ error: '해당 담당 직원을 찾을 수 없습니다.' });
      return;
    }

    const phone = String(req.body?.phone ?? '').trim().slice(0, 24);
    const displayName = String(req.body?.displayName ?? '').trim().slice(0, 60);
    const department = String(req.body?.department ?? '').trim().slice(0, 80);
    const role = String(req.body?.role ?? target.role) as RbacRole;

    const phoneDigits = phone.replace(/\D/g, '');
    if (
      !phone ||
      phoneDigits.length < 7 ||
      phoneDigits.length > 13 ||
      !/^[0-9+\-\s()]+$/.test(phone) ||
      !displayName ||
      (role !== 'admin' && role !== 'staff' && role !== 'viewer')
    ) {
      res.status(400).json({ error: '전화번호(숫자 7~13자리), 성명, 역할을 정확히 입력해 주세요.' });
      return;
    }

    const duplicate = db.staffProfiles.find(
      (s) => s.uid !== uid && s.phone.replace(/\D/g, '') === phoneDigits,
    );
    if (duplicate) {
      res.status(409).json({ error: `이미 등록된 전화번호입니다 (${duplicate.displayName}).` });
      return;
    }

    if (target.role === 'admin' && role !== 'admin') {
      const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
      if (adminCount <= 1) {
        res.status(400).json({ error: '최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.' });
        return;
      }
    }

    target.phone = phone;
    target.displayName = displayName;
    target.department = department || target.department || '세종시 다정동 행정복지센터';
    target.role = role;
    target.updatedAt = new Date().toISOString();

    if (target.uid === req.session!.uid) {
      const nextSession: SessionPayload = {
        ...req.session!,
        displayName: target.displayName,
        department: target.department,
        role: target.role,
        iat: Date.now(),
      };
      setSessionCookie(res, req, nextSession);
    }

    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      '담당 직원 정보 수정',
      `${target.displayName}(${target.phone}) · ${target.role}`,
    );
    saveDb(db);
    res.json(target);
  });

  app.delete('/api/staff/:uid', requireUnlocked, requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const uid = String(req.params.uid ?? '');
    const index = db.staffProfiles.findIndex((s) => s.uid === uid);
    if (index === -1) {
      res.status(404).json({ error: '해당 담당 직원을 찾을 수 없습니다.' });
      return;
    }

    const target = db.staffProfiles[index];
    if (target.uid === req.session!.uid) {
      res.status(400).json({ error: '현재 접속 중인 본인 계정은 삭제할 수 없습니다.' });
      return;
    }

    if (target.role === 'admin') {
      const adminCount = db.staffProfiles.filter((s) => s.role === 'admin').length;
      if (adminCount <= 1) {
        res.status(400).json({ error: '최소 1명의 총괄 관리자(Admin)가 유지되어야 합니다.' });
        return;
      }
    }

    db.staffProfiles.splice(index, 1);
    appendAudit(
      db,
      req.session!.displayName,
      req.session!.role,
      '담당 직원 삭제',
      `${target.displayName}(${target.phone}) · ${target.role}`,
    );
    saveDb(db);
    res.json({ ok: true });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: '요청하신 API 경로를 찾을 수 없습니다.' });
  });

  // --- Vite / Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Dajeong-dong Civic Org Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
