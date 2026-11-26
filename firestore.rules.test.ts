/**
 * Security Rule Verification Suite for Dajeong-dong Civic Organization Manager
 * Verifies the "Dirty Dozen" adversarial payloads defined in security_spec.md.
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  description: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated Read/Write',
    collection: '/members/m1',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Anonymous/null auth context attempting to read member roster.',
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Admin Spoof',
    collection: '/auditLogs',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Token claiming admin email without email_verified == true.',
  },
  {
    id: 'DD-03',
    name: 'Self-Assigned Admin Escalation',
    collection: '/staffProfiles/user123',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Non-admin user attempting to set role: admin during registration.',
  },
  {
    id: 'DD-04',
    name: 'Shadow Ghost Field Injection',
    collection: '/organizations/org1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Injecting undeclared field isVerified: true alongside valid payload.',
  },
  {
    id: 'DD-05',
    name: 'ID Poisoning (1.5KB Document ID)',
    collection: '/members/' + 'a'.repeat(1500),
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Oversized document ID violating isValidId() 128-char boundary.',
  },
  {
    id: 'DD-06',
    name: 'OwnerId Spoofing',
    collection: '/members/m2',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Authenticated user A creating record with ownerId set to user B.',
  },
  {
    id: 'DD-07',
    name: 'Orphaned PII Subdocument',
    collection: '/members/missing/pii/sensitive',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Writing PII sub-document when parent member document does not exist.',
  },
  {
    id: 'DD-08',
    name: 'Viewer Accessing Isolated PII',
    collection: '/members/m1/pii/sensitive',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Viewer role blocked from reading encrypted phone/bank PII.',
  },
  {
    id: 'DD-09',
    name: 'Client Timestamp Forgery',
    collection: '/meetings/mt1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Submitting client-side createdAt not matching request.time.',
  },
  {
    id: 'DD-10',
    name: 'Unauthorized Allowance Category',
    collection: '/allowanceSettlements/s1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Attempting to create settlement with allowanceType: NONE.',
  },
  {
    id: 'DD-11',
    name: 'Terminal State Mutation',
    collection: '/allowanceSettlements/s1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Non-admin attempting to edit a confirmed allowance settlement.',
  },
  {
    id: 'DD-12',
    name: 'Audit Log Tampering',
    collection: '/auditLogs/log1',
    operation: 'delete',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Attempting to delete or modify an immutable audit log entry.',
  },
];
