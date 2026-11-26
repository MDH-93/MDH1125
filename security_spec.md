# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Identity Integrity & Verified Auth**: Every read/write requires `request.auth != null && request.auth.token.email_verified == true`. Every user-owned document enforces `ownerId == request.auth.uid`.
2. **PII Isolation (Split Collection)**: Contact phone numbers, home addresses, bank accounts, and birth dates are isolated in `/members/{memberId}/pii/sensitive` and are NEVER stored in `/members/{memberId}`. Access to `/pii/sensitive` requires parent `/members/{memberId}` existence (`Master Gate`) and blocks `viewer` RBAC roles.
3. **RBAC Privilege Escalation Guard**: Self-creating `/staffProfiles/{uid}` is strictly restricted to `role == 'viewer'` and `approved == true`; only a verified `isAdmin()` can assign `admin` or `staff` roles or modify `/admins/{uid}`.
4. **Allowance Integrity**: Only `TONGJANG` (통장협의회) and `MEETING_ONLY` (주민자치회, 지역사회보장협의체) organizations are permitted in `/allowanceSettlements/{settlementId}`. Once `status == 'confirmed'`, non-admins cannot mutate the settlement record (Terminal State Locking).
5. **Immutable Audit Trail**: `/auditLogs/{logId}` supports `create` only for authenticated users on their own `ownerId`, and strictly forbids `update` or `delete` by any non-admin client.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: `{}` sent with `auth = null` to `/members/m1` -> DENIED.
2. **Unverified Email Admin Spoof**: `auth.token = { email: 'daheemin93@gmail.com', email_verified: false }` reading `/auditLogs` -> DENIED.
3. **Self-Assigned Admin Escalation**: Non-admin user creating `/staffProfiles/{uid}` with `role: 'admin'` -> DENIED.
4. **Shadow Ghost Field Injection**: Creating `/organizations/org1` with all valid fields plus `{ isVerified: true }` -> DENIED by `hasOnly()`.
5. **ID Poisoning (1.5KB Document ID)**: Creating `/members/${'a'.repeat(1500)}` -> DENIED by `isValidId()`.
6. **OwnerId Spoofing**: User A creating `/members/m2` with `ownerId: 'userB'` -> DENIED.
7. **Orphaned PII Subdocument**: Creating `/members/nonexistent/pii/sensitive` -> DENIED by parent `exists()` Master Gate.
8. **Viewer Accessing Isolated PII**: User with `staffProfiles/{uid}.role == 'viewer'` reading `/members/m1/pii/sensitive` -> DENIED.
9. **Client Timestamp Forgery**: Creating `/meetings/mt1` with `createdAt: '2020-01-01T00:00:00Z'` instead of `serverTimestamp()` -> DENIED.
10. **Unauthorized Allowance Category (`NONE`)**: Creating `/allowanceSettlements/s1` with `allowanceType: 'NONE'` (e.g., 새마을협의회) -> DENIED.
11. **Terminal State Mutation**: Updating `/allowanceSettlements/s1` after `status == 'confirmed'` by non-admin -> DENIED.
12. **Audit Log Tampering**: Updating or deleting `/auditLogs/log1` -> DENIED.
