import type { NoticeType } from '../types/domain';

export interface NoticeDraftInput {
  orgName: string;
  noticeType: NoticeType;
  docNumber: string;
  title: string;
  meetingDateTime: string;
  location: string;
  agenda: string;
  contactName: string;
  contactPhone: string;
}

function formatKoreanDateTime(raw: string): string {
  if (!raw) return '추후 별도 통지';
  if (!raw.includes('T')) return raw;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const w = weekdays[date.getDay()];
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}. ${m}. ${d}.(${w}) ${hh}:${mm}`;
}

function getTodayKoreanStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}. ${now.getMonth() + 1}. ${now.getDate()}.`;
}

export function generateOfficialDocument(input: NoticeDraftInput): string {
  const formattedTime = formatKoreanDateTime(input.meetingDateTime);
  const todayStamp = getTodayKoreanStamp();
  const cleanAgenda = input.agenda
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => `    ${idx + 1}) ${line.replace(/^\d+[.)]\s*/, '')}`)
    .join('\n');

  const basisLine =
    input.noticeType === '임기만료안내'
      ? `1. 세종특별자치시 ${input.orgName} 운영 조례 및 위촉 규정과 관련됩니다.`
      : `1. 다정동 행정 발전 및 ${input.orgName}의 원활한 운영을 위하여 아래와 같이 ${input.noticeType}을(를) 개최하오니 참석하여 주시기 바랍니다.`;

  const closingLine =
    input.noticeType === '임기만료안내'
      ? `3. 행정사항: 연임 희망 여부 및 구비서류를 임기 만료 15일 전까지 다정동 행정복지센터로 제출하여 주시기 바랍니다.`
      : `3. 행정사항: 참석 여부를 회의 전일까지 담당자에게 회신하여 주시기 바라며, 부득이한 사유로 불참 시 사전 연락 바랍니다.`;

  return `세 종 특 별 자 치 시  다 정 동 행 정 복 지 센 터

수  신 : ${input.orgName} 회원(위원) 귀하
제  목 : ${input.title || `${input.orgName} ${input.noticeType} 개최 안내`}
────────────────────────────────────────────────────────────

${basisLine}

2. 개최(안내) 개요
  가. 일    시 : ${formattedTime}
  나. 장    소 : ${input.location || '다정동 행정복지센터 2층 회의실'}
  다. 주요내용 :
${cleanAgenda || '    1) 동 행정 주요 시정 홍보 및 협조사항 전달\n    2) 자체 안건 심의 및 토의'}

${closingLine}

붙임  관련 회의 자료 1부(현장 배부).  끝.


                        ${todayStamp}

            세 종 특 별 자 치 시  다 정 동 장  (직인생략)

────────────────────────────────────────────────────────────
문서번호 : ${input.docNumber || '다정동-2026-001'}
담당자 : ${input.contactName || '직능단체 담당 주무관'}  연락처 : ${input.contactPhone || '044-301-6814'}
주소 : (30126) 세종특별자치시 다정중앙로 20, 다정동 행정복지센터`;
}

export function generateSmsMessage(input: NoticeDraftInput): string {
  const formattedTime = formatKoreanDateTime(input.meetingDateTime);
  const firstAgenda =
    input.agenda
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)[0] ?? '주요 현안 논의 및 시정 안내';

  if (input.noticeType === '임기만료안내') {
    return `[세종시 다정동 행정복지센터]
${input.orgName} 위원님, 안녕하십니까.
현재 위촉 중인 위원 임기 만료가 30일 이내로 도래하여 안내드립니다.

■ 기준일시: ${formattedTime}
■ 제출처: ${input.location || '다정동 행정복지센터 민원행정팀'}
■ 안내사항: ${firstAgenda}

연임 의사 확인 및 관련 서류 문의를 위해 아래 연락처로 회신 부탁드립니다.
문의: ${input.contactName || '담당 주무관'} (${input.contactPhone || '044-301-6814'})`;
  }

  return `[세종시 다정동 행정복지센터]
${input.orgName} ${input.noticeType} 안내드립니다.

■ 일시: ${formattedTime}
■ 장소: ${input.location || '다정동 행정복지센터 2층 회의실'}
■ 안건: ${firstAgenda}

바쁘시더라도 꼭 참석 부탁드리며, 불참 시 사전 연락 바랍니다.
문의: ${input.contactName || '담당 주무관'} (${input.contactPhone || '044-301-6814'})`;
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
