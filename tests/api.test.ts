/** Full-stack authentication and five-role authorization regression suite. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STAFF, STUDENTS } from '../database/dataset.js';
import { hashSecret } from '../server/crypto.js';

process.env.SCRYPT_LOG_N = '14';
const TEST_DIRECTORY = mkdtempSync(join(tmpdir(), 'codk7-api-'));
const TEST_DATABASE_PATH = join(TEST_DIRECTORY, 'integration.sqlite');
const TEST_PASSWORD = 'Codk7-Test-Password-2026!';
// `npm run test:api:postgres` runs the same suite on PostgreSQL (PGlite).
const USE_POSTGRES = process.env.TEST_DB === 'postgres';
let server: ChildProcess | undefined;
let baseUrl = '';
let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = ''): void {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failed += 1;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

class Session {
  private cookie = '';

  async request(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown; headers: Headers }> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const text = await response.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) as unknown : null; } catch { data = text; }
    return { status: response.status, data, headers: response.headers };
  }

  get(path: string) { return this.request('GET', path); }
  post(path: string, body?: unknown) { return this.request('POST', path, body); }
}

async function login(identifier: string): Promise<Session> {
  const session = new Session();
  const response = await session.post('/api/login', { identifier, password: TEST_PASSWORD });
  check(`${identifier} can authenticate`, response.status === 200, `status ${response.status}`);
  return session;
}

function mixedCaseId(identifier: string): string {
  return /[a-z]/i.test(identifier) ? identifier.toUpperCase() : identifier;
}

async function findPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (!address || typeof address === 'string') return reject(new Error('Could not allocate a port.'));
      const port = address.port;
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Server did not start in time.');
}

async function prepareDatabase(): Promise<void> {
  const testHash = await hashSecret(TEST_PASSWORD);
  execFileSync(process.execPath, ['--import', 'tsx', 'database/seed.ts'], {
    stdio: 'ignore',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_PATH: TEST_DATABASE_PATH,
      SAS_INTERNAL_TEST_PASSWORD_HASH: testHash,
    },
  });
}

async function run(): Promise<void> {
  console.log('\nAuthentication and official account set:\n');
  const health = await fetch(`${baseUrl}/api/health`).then(async (response) => ({ status: response.status, data: await response.json() as unknown }));
  check('backend health reports server mode', health.status === 200 && record(health.data).mode === 'server');

  const anonymous = new Session();
  const invalid = await anonymous.post('/api/login', { identifier: STUDENTS[0].id, password: 'incorrect' });
  check('invalid password is rejected', invalid.status === 401 && record(invalid.data).code === 'INVALID_CREDENTIALS');
  check('anonymous protected request is rejected', (await anonymous.get('/api/admin/stats')).status === 401);

  const sessionsById = new Map<string, Session>();
  for (const person of [...STAFF, ...STUDENTS]) {
    const byId = await login(mixedCaseId(person.id));
    sessionsById.set(person.id, byId);
    const me = await byId.get('/api/me');
    const user = record(record(me.data).user);
    const expectedRole = 'role' in person ? person.role : 'Student';
    check(`${person.id} session has correct role`, user.id === person.id && user.role === expectedRole);
  }
  for (const person of [...STAFF, ...STUDENTS]) {
    const byEmail = await login(person.email);
    const user = record(record((await byEmail.get('/api/me')).data).user);
    const expectedRole = 'role' in person ? person.role : 'Student';
    check(`${person.email} email login resolves the correct account`, user.id === person.id && user.role === expectedRole);
  }
  const simultaneousLogins = await Promise.all([...STAFF, ...STUDENTS].map(async (person) => {
    const session = new Session();
    const response = await session.post('/api/login', { identifier: person.id, password: TEST_PASSWORD });
    const me = response.status === 200 ? await session.get('/api/me') : null;
    return response.status === 200 && me?.status === 200;
  }));
  check('all 16 official users can log in simultaneously', simultaneousLogins.every(Boolean));

  console.log('\nFive-role backend authorization:\n');
  const system = sessionsById.get('STF00001')!;
  const registrar = sessionsById.get('STF00002')!;
  const affairs = sessionsById.get('STF00003')!;
  const advisor = sessionsById.get('STF00004')!;
  const otherAdvisor = sessionsById.get('STF00005')!;
  const student = sessionsById.get('STU00001')!;

  check('System Admin can read university settings', (await system.get('/api/settings')).status === 200);
  check('System Admin can read staff management', (await system.get('/api/admin/staff')).status === 200);
  check('Registrar Admin can read staff roster', (await registrar.get('/api/admin/staff')).status === 200);
  const advisorRosterForAffairs = await affairs.get('/api/admin/advisors');
  check(
    'Student Affairs Admin can read the five-advisor read-only roster',
    advisorRosterForAffairs.status === 200 && Array.isArray(advisorRosterForAffairs.data) &&
      advisorRosterForAffairs.data.length === 5 && advisorRosterForAffairs.data.every((row) => record(row).role === 'Advisor'),
  );
  check('System Admin can read the advisor roster', (await system.get('/api/admin/advisors')).status === 200);
  check('Registrar Admin can read the advisor roster', (await registrar.get('/api/admin/advisors')).status === 200);
  check('Registrar Admin cannot mutate system settings', (await registrar.post('/api/admin/settings', { portal_notice: 'test' })).status === 403);
  check('Student Affairs Admin cannot mutate system settings', (await affairs.post('/api/admin/settings', { portal_notice: 'test' })).status === 403);
  const institutionStats = await affairs.get('/api/admin/stats');
  const stats = record(institutionStats.data);
  check(
    'Student Affairs Admin receives complete institution statistics',
    institutionStats.status === 200 && stats.totalStudents === 8 && stats.totalAdvisors === 5 &&
      stats.totalAdmins === 3 && stats.totalMajors === 5 && stats.totalCourses === 110 &&
      stats.atRiskStudents === 2 && stats.goodStandingStudents === 6 && stats.averageGpa === 2.81,
  );
  check('Student Affairs Admin cannot read the full staff-management endpoint', (await affairs.get('/api/admin/staff')).status === 403);
  check('Student Affairs Admin cannot mutate staff accounts', (await affairs.post('/api/admin/update-staff', { id: 'STF00004' })).status === 404);
  check(
    'Student Affairs Admin cannot mutate registrar-owned academic records',
    (await affairs.post('/api/admin/update-student', { id: STUDENTS[0].id, advisor_id: STAFF.find((person) => person.role === 'Advisor')!.id })).status === 403,
  );
  check(
    'Registrar Admin can update registrar-owned academic records',
    (await registrar.post('/api/admin/update-student', { id: STUDENTS[0].id, advisor_id: STUDENTS[0].advisorId })).status === 200,
  );
  const advisorRoster = await advisor.get('/api/admin/students');
  check(
    'Advisor roster exposes only assigned students for the study-plan selector',
    advisorRoster.status === 200 && Array.isArray(advisorRoster.data) &&
      advisorRoster.data.length > 0 && advisorRoster.data.every((row) => record(row).advisor_id === 'STF00004'),
  );
  check('Advisor cannot read institution statistics', (await advisor.get('/api/admin/stats')).status === 403);

  const assignedDetail = await advisor.get('/api/admin/student/STU00001/detail');
  check(
    'Advisor can read detail for an assigned student',
    assignedDetail.status === 200 && record(record(assignedDetail.data).profile).id === 'STU00001' && Array.isArray(record(assignedDetail.data).studyPlan),
  );
  check(
    'Advisor cannot read detail for an unassigned student',
    (await advisor.get('/api/admin/student/STU00002/detail')).status === 403,
  );
  check(
    'System Admin can read any student detail',
    (await system.get('/api/admin/student/STU00002/detail')).status === 200,
  );
  check(
    'Student Affairs Admin can read student detail',
    (await affairs.get('/api/admin/student/STU00002/detail')).status === 200,
  );
  check(
    'Student cannot use the staff student-detail endpoint',
    (await student.get('/api/admin/student/STU00001/detail')).status === 403,
  );

  check(
    'Advisor can read advising for an assigned student through the staff route',
    (await advisor.get('/api/admin/student/STU00001/advising')).status === 200,
  );
  check(
    'Advisor cannot read advising for an unassigned student through the staff route',
    (await advisor.get('/api/admin/student/STU00002/advising')).status === 403,
  );
  check(
    'Advisor can read the published plan for an assigned student',
    (await advisor.get('/api/student/STU00001/study-plan')).status === 200,
  );
  check(
    'Advisor cannot read the published plan for an unassigned student',
    (await advisor.get('/api/student/STU00002/study-plan')).status === 403,
  );
  check(
    'Registrar Admin can read any student advising report',
    (await registrar.get('/api/admin/student/STU00002/advising')).status === 200,
  );

  const createdNote = await advisor.post('/api/advisor/notes', { student_id: 'STU00001', content: 'Integration note' });
  const createdNoteId = Number(record(createdNote.data).id);
  check('Advisor can add a note for an assigned student', createdNote.status === 200 && Number.isSafeInteger(createdNoteId));
  const advisorNotes = await advisor.get('/api/advisor/notes/STU00001');
  check(
    'Advisor can read only their notes for an assigned student',
    advisorNotes.status === 200 && Array.isArray(advisorNotes.data) && advisorNotes.data.some((note) => record(note).id === createdNoteId),
  );
  check(
    'Advisor cannot add a note for an unassigned student',
    (await advisor.post('/api/advisor/notes', { student_id: 'STU00002', content: 'Blocked note' })).status === 403,
  );
  check(
    'Another Advisor cannot read notes for a student not assigned to them',
    (await otherAdvisor.get('/api/advisor/notes/STU00001')).status === 403,
  );
  check(
    'Administrators cannot read private Advisor notes',
    (await system.get('/api/advisor/notes/STU00001')).status === 403,
  );
  check(
    'Another Advisor cannot delete a note they do not own',
    (await otherAdvisor.post('/api/advisor/notes/delete', { id: createdNoteId })).status === 404,
  );
  check(
    'Advisor can delete their own note',
    (await advisor.post('/api/advisor/notes/delete', { id: createdNoteId })).status === 200,
  );

  const sentMessage = await student.post('/api/messages', { receiver_id: 'STF00004', content: 'Performance regression message' });
  check('Student can send an advisor message through the scoped relationship query', sentMessage.status === 200);
  const advisorConversation = await advisor.get('/api/messages?with=STU00001');
  check(
    'Advisor conversation query returns the scoped message',
    advisorConversation.status === 200 && Array.isArray(advisorConversation.data) &&
      advisorConversation.data.some((message) => record(message).content === 'Performance regression message'),
  );
  const advisorUnread = await advisor.get('/api/messages/unread');
  check(
    'Advisor unread counts return the student message',
    advisorUnread.status === 200 && Array.isArray(advisorUnread.data) &&
      advisorUnread.data.some((count) => record(count).sender_id === 'STU00001' && Number(record(count).count) === 1),
  );
  check('Advisor can mark the scoped message as read', (await advisor.post('/api/messages/read', { senderId: 'STU00001' })).status === 200);

  check('Student can read their own profile', (await student.get('/api/student/STU00001/profile')).status === 200);
  check('Student cannot read another student profile', (await student.get('/api/student/STU00002/profile')).status === 403);
  check('Student can read only their own published plan', (await student.get('/api/student/STU00001/study-plan')).status === 200);
  check('Student cannot read another student published plan', (await student.get('/api/student/STU00002/study-plan')).status === 403);
  check('Registrar Admin can read any selected student published plan', (await registrar.get('/api/student/STU00002/study-plan')).status === 200);
  check('Student Affairs Admin can read any selected student published plan', (await affairs.get('/api/student/STU00002/study-plan')).status === 200);
  for (const [studentId, major] of [
    ['STU00001', 'Cyber and Information Security'],
    ['STU00004', 'Data Science and Artificial Intelligence'],
  ]) {
    const plan = await system.get(`/api/student/${studentId}/study-plan`);
    const planRows = Array.isArray(plan.data) ? plan.data.map(record) : [];
    check(
      `${major} does not receive the Network Computing Diploma Second Year plan`,
      plan.status === 200 && !planRows.some((row) => row.level === 'Diploma Second Year' || row.code === 'CSNW2102'),
    );
    const advising = await system.get(`/api/admin/student/${studentId}/advising`);
    const status = record(record(advising.data).planDataStatus);
    check(
      `${major} advising reports its unavailable official plan data`,
      advising.status === 200 && status.available === false && Array.isArray(status.unavailableLevels) && status.unavailableLevels.includes('Diploma Second Year'),
    );
  }
  const chatWithoutConsent = await student.post('/api/chat', { message: 'plan' });
  check(
    'AI chat requires accepting the privacy notice first',
    chatWithoutConsent.status === 403 && record(chatWithoutConsent.data).code === 'AI_CONSENT_REQUIRED',
  );
  check('accepting the AI privacy notice succeeds', (await student.post('/api/account/ai-consent', { accepted: true })).status === 200);
  check('session reports the AI consent', record(record((await student.get('/api/me')).data).user).aiConsent === true);
  const incompletePlanChat = await student.post('/api/chat', { message: 'plan' });
  check(
    'AI fallback reports incomplete source data instead of another major curriculum',
    incompletePlanChat.status === 200 && String(record(incompletePlanChat.data).reply).includes('incomplete'),
  );
  const chatHistory = await student.get('/api/chat/history');
  check(
    'chat history returns the persisted user and advisor messages',
    chatHistory.status === 200 && Array.isArray(chatHistory.data) && chatHistory.data.length >= 2,
  );
  check('Student cannot access admin endpoints', (await student.get('/api/admin/stats')).status === 403);
  check('anonymous institution statistics request is rejected', (await anonymous.get('/api/admin/stats')).status === 401);
  check(
    'official-account deletion endpoint is not exposed',
    (await system.post('/api/admin/delete-user', { id: STUDENTS[1].id })).status === 404,
  );
  check(
    'official staff identity mutation endpoint is not exposed',
    (await system.post('/api/admin/update-staff', { id: STAFF[3].id, email: 'changed@example.invalid' })).status === 404,
  );
  check(
    'official password-rotation endpoint is not exposed',
    (await system.post('/api/set-password', { currentPassword: TEST_PASSWORD, password: 'Different-Test-Password-2026!' })).status === 404,
  );

  const studentList = await system.get('/api/admin/students');
  check('administrator sees exactly 8 official students', studentList.status === 200 && Array.isArray(studentList.data) && studentList.data.length === 8);
  const staffList = await system.get('/api/admin/staff');
  check('staff endpoint exposes exactly 8 official staff accounts', staffList.status === 200 && Array.isArray(staffList.data) && staffList.data.length === 8);
  const unavailablePlanUpdate = await registrar.post('/api/admin/update-student', {
    id: 'STU00001',
    level: 'Diploma Second Year',
  });
  check(
    'Registrar cannot assign courses for an unavailable official study plan',
    unavailablePlanUpdate.status === 400 && record(unavailablePlanUpdate.data).code === 'MISSING_STUDY_PLAN',
  );
  const cyberProfile = await system.get('/api/student/STU00001/profile');
  check(
    'Rejected unavailable-plan update leaves the official student record unchanged',
    cyberProfile.status === 200 && record(cyberProfile.data).level === 'Advanced Diploma',
  );

  console.log('\nCredential lifecycle (AA-07):\n');
  const target = STUDENTS[7];
  const adminSession = system;
  const strongPassword = 'Another-Strong-Pass-77!';
  const targetSession = await login(target.id);
  const wrongCurrent = await targetSession.post('/api/account/password', { currentPassword: 'not-the-password', newPassword: strongPassword });
  check('password change rejects a wrong current password', wrongCurrent.status === 403 && record(wrongCurrent.data).code === 'INVALID_CURRENT_PASSWORD');
  const weakChange = await targetSession.post('/api/account/password', { currentPassword: TEST_PASSWORD, newPassword: 'short1!' });
  check('password change enforces the 12-character policy', weakChange.status === 400 && record(weakChange.data).code === 'PASSWORD_TOO_SHORT');
  const otherDevice = await login(target.id);
  const changed = await targetSession.post('/api/account/password', { currentPassword: TEST_PASSWORD, newPassword: strongPassword });
  check('password change succeeds with the current password', changed.status === 200);
  check('password change ends the account\'s other sessions', (await otherDevice.get('/api/me')).status === 401);
  check('password change keeps the current session', (await targetSession.get('/api/me')).status === 200);
  const oldLogin = await new Session().post('/api/login', { identifier: target.id, password: TEST_PASSWORD });
  check('old password no longer works', oldLogin.status === 401);
  const newSession = new Session();
  check('new password works', (await newSession.post('/api/login', { identifier: target.id, password: strongPassword })).status === 200);

  const resetSelf = await adminSession.post(`/api/admin/accounts/${STAFF[0].id}/reset-password`);
  check('administrator cannot reset their own password through the admin route', resetSelf.status === 400);
  check('student cannot reset passwords', (await newSession.post(`/api/admin/accounts/${STUDENTS[0].id}/reset-password`)).status === 403);
  const reset = await adminSession.post(`/api/admin/accounts/${target.id}/reset-password`);
  const temporaryPassword = String(record(reset.data).temporaryPassword ?? '');
  check('admin reset returns a random temporary password once', reset.status === 200 && temporaryPassword.length >= 12 && temporaryPassword !== strongPassword);
  check('admin reset ends the target\'s sessions', (await newSession.get('/api/me')).status === 401);
  const forced = new Session();
  const forcedLogin = await forced.post('/api/login', { identifier: target.id, password: temporaryPassword });
  check('temporary password signs in and flags a mandatory change', forcedLogin.status === 200 && record(record(forcedLogin.data).user).mustChangePassword === true);
  check('a forced-change session can still read /api/me', (await forced.get('/api/me')).status === 200);
  const blocked = await forced.get('/api/contacts');
  check('a forced-change session is blocked from other routes', blocked.status === 403 && record(blocked.data).code === 'PASSWORD_CHANGE_REQUIRED');
  check('changing the password lifts the block', (await forced.post('/api/account/password', { currentPassword: temporaryPassword, newPassword: 'Third-Strong-Pass-88!' })).status === 200 && (await forced.get('/api/contacts')).status === 200);

  check('administrator cannot disable their own account', (await adminSession.post(`/api/admin/accounts/${STAFF[0].id}/active`, { active: false })).status === 400);
  const accounts = await adminSession.get('/api/admin/accounts');
  check('administrator can list accounts with status', accounts.status === 200 && Array.isArray(record(accounts.data).accounts));
  const liveSession = await login(STUDENTS[6].id);
  check('administrator can disable an account', (await adminSession.post(`/api/admin/accounts/${STUDENTS[6].id}/active`, { active: false })).status === 200);
  check('a disabled account\'s session stops resolving', (await liveSession.get('/api/me')).status === 401);
  check('a disabled account cannot sign in', (await new Session().post('/api/login', { identifier: STUDENTS[6].id, password: TEST_PASSWORD })).status === 401);
  check('administrator can re-enable an account', (await adminSession.post(`/api/admin/accounts/${STUDENTS[6].id}/active`, { active: true })).status === 200);
  check('a re-enabled account can sign in again', (await new Session().post('/api/login', { identifier: STUDENTS[6].id, password: TEST_PASSWORD })).status === 200);

  console.log('\nAudit trail and AI privacy (AA-11, AA-12):\n');
  check('only the System Admin can read the audit trail', (await advisor.get('/api/admin/audit')).status === 403 && (await affairs.get('/api/admin/audit')).status === 403);
  check('anonymous audit request is rejected', (await new Session().get('/api/admin/audit')).status === 401);
  const audit = await adminSession.get('/api/admin/audit?limit=200');
  const entries = Array.isArray(record(audit.data).entries) ? record(audit.data).entries as Array<Record<string, unknown>> : [];
  const actions = new Set(entries.map((entry) => String(entry.action)));
  check('audit trail records sign-ins', audit.status === 200 && actions.has('login.success'));
  check('audit trail records password changes and resets', actions.has('password.change') && actions.has('password.reset'));
  check('audit trail records account disable and enable', actions.has('account.disable') && actions.has('account.enable'));
  check('audit trail records AI consent', actions.has('ai.consent.granted'));
  const auditText = JSON.stringify(audit.data);
  check('audit trail never contains passwords', !auditText.includes(temporaryPassword) && !auditText.includes(strongPassword) && !auditText.includes(TEST_PASSWORD));
  const firstPage = await adminSession.get('/api/admin/audit?limit=2');
  const nextBefore = record(firstPage.data).nextBefore;
  const secondPage = typeof nextBefore === 'number' ? await adminSession.get(`/api/admin/audit?limit=2&before=${nextBefore}`) : null;
  check('audit trail pages through older entries', secondPage?.status === 200 && Array.isArray(record(secondPage.data).entries));

  const aiUser = await login(STUDENTS[5].id);
  check('AI chat is refused until consent is given', (await aiUser.post('/api/chat', { message: 'hello' })).status === 403);
  check('consent input is validated', (await aiUser.post('/api/account/ai-consent', { accepted: 'yes' })).status === 400);
  await aiUser.post('/api/account/ai-consent', { accepted: true });
  check('AI chat works after consent', (await aiUser.post('/api/chat', { message: 'hello' })).status === 200);
  const savedChat = (await aiUser.get('/api/chat/history')).data;
  check('AI conversation is saved', Array.isArray(savedChat) && savedChat.length >= 2);
  check('withdrawing consent succeeds', (await aiUser.post('/api/account/ai-consent', { accepted: false })).status === 200);
  check('withdrawing consent deletes saved AI conversations', ((await aiUser.get('/api/chat/history')).data as unknown[]).length === 0);
  check('AI chat is refused again after withdrawal', (await aiUser.post('/api/chat', { message: 'hello' })).status === 403);

  console.log('\nSession and response security:\n');
  const me = await system.get('/api/me');
  check('session response contains no password material', !JSON.stringify(me.data).replace(/mustChangePassword/g, '').toLowerCase().includes('password'));
  check('authenticated API responses are not cached', me.headers.get('cache-control') === 'no-store');
  check('logout succeeds', (await student.post('/api/logout')).status === 200);
  check('logout invalidates the session', (await student.get('/api/me')).status === 401);
}

async function main(): Promise<void> {
  try {
    const testHash = await hashSecret(TEST_PASSWORD);
    if (!USE_POSTGRES) await prepareDatabase();
    const port = await findPort();
    baseUrl = `http://127.0.0.1:${port}`;
    console.log(`Database engine: ${USE_POSTGRES ? 'PostgreSQL (PGlite)' : 'SQLite'}`);
    server = spawn(process.execPath, ['--import', 'tsx', USE_POSTGRES ? 'tests/pglite-entry.ts' : 'server.ts'], {
      env: {
        ...process.env, NODE_ENV: 'test', SAS_INTERNAL_API_ONLY: '1', PORT: String(port), DATABASE_PATH: TEST_DATABASE_PATH, GEMINI_API_KEY: '',
        ...(USE_POSTGRES ? { SAS_INTERNAL_TEST_PASSWORD_HASH: testHash } : {}),
      },
      stdio: 'ignore',
      detached: process.platform !== 'win32',
    });
    await waitForServer();
    await run();
  } finally {
    if (server?.pid) {
      try { process.kill(process.platform === 'win32' ? server.pid : -server.pid, 'SIGKILL'); } catch { server.kill('SIGKILL'); }
    }
    if (process.platform === 'win32') {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    rmSync(TEST_DIRECTORY, { recursive: true, force: true });
  }
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
