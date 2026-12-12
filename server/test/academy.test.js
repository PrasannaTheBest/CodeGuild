import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, prOpened } from './helpers.js';
import { LESSONS, parsePrUrl } from '../src/academy.js';

const MENTOR = 1; // priya-dev, a senior in the test seed

async function enrolDemo(s, login = 'neha-learns') {
  const res = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Neha Gupta', githubLogin: login, email: 'neha@example.test' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.student;
}

async function finishLessons(s, id) {
  for (const l of LESSONS) {
    const r = await s.api(`/academy/students/${id}/lessons/${l.id}/complete`, { method: 'POST' });
    assert.equal(r.status, 200);
  }
}

/** Submit, approve and mark merged one PR on the student's own repo task. */
async function mergedPr(s, studentId, n, taskId = 1) {
  const c = await s.api(`/academy/students/${studentId}/contributions`, {
    method: 'POST', body: { taskId, prUrl: `https://github.com/PrasannaTheBest/CodeGuild/pull/${n}` },
  });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const a = await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'approve' } });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const m = await s.api(`/academy/contributions/${c.body.id}/mark-merged`, { method: 'POST', body: { mentorId: MENTOR } });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  return m.body;
}

test('parsePrUrl accepts GitHub pull request links only', () => {
  assert.deepEqual(parsePrUrl('https://github.com/vitejs/vite/pull/42'), { owner: 'vitejs', repo: 'vite', number: 42, fullName: 'vitejs/vite' });
  assert.equal(parsePrUrl('https://github.com/vitejs/vite/issues/42'), null);
  assert.equal(parsePrUrl('https://evil.test/vitejs/vite/pull/42'), null);
});

test('enrolment with Stripe: Checkout session, then the webhook unlocks the course', async () => {
  const s = setup();
  try {
    const res = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Neha Gupta', githubLogin: '@neha-learns', email: 'neha@example.test' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.student.status, 'pending_payment');
    assert.equal(res.body.student.github_login, 'neha-learns');
    assert.match(res.body.checkoutUrl, /^https:\/\/checkout\.stripe\.test\/cs_test_1$/);

    const params = s.stripe.calls.checkoutSessions[0];
    assert.equal(params.mode, 'payment');
    assert.equal(params.line_items[0].price_data.unit_amount, 4900);
    assert.equal(params.billing_address_collection, 'required');
    assert.equal(params.metadata.kind, 'academy_enrollment');
    assert.match(params.success_url, /\/academy\?student=\d+&session_id=\{CHECKOUT_SESSION_ID\}$/);

    // Locked until paid.
    const locked = await s.api(`/academy/students/${res.body.student.id}/lessons/${LESSONS[0].id}/complete`, { method: 'POST' });
    assert.equal(locked.status, 402);

    const session = s.stripe.checkout.pay('cs_test_1');
    const hook = await s.stripeEvent('checkout.session.completed', session, { id: 'evt_cs_1' });
    assert.equal(hook.status, 200);
    assert.equal(hook.body.result.student.status, 'enrolled');
    const again = await s.stripeEvent('checkout.session.completed', session, { id: 'evt_cs_1' });
    assert.equal(again.body.result.duplicate, true);

    const detail = await s.api(`/academy/students/${res.body.student.id}`);
    assert.equal(detail.body.student.paid_with, 'stripe');
    assert.equal(detail.body.student.mentor.id, MENTOR);

    const dup = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Neha', githubLogin: 'neha-learns' } });
    assert.equal(dup.status, 409);

    const overview = await s.api('/academy/overview');
    assert.equal(overview.body.stats.students, 1);
    assert.equal(overview.body.stats.revenue_cents, 4900);
  } finally {
    await s.close();
  }
});

test('returning from Checkout confirms payment without waiting for the webhook', async () => {
  const s = setup();
  try {
    const { body } = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Neha', githubLogin: 'neha-learns' } });
    const unpaid = await s.api(`/academy/students/${body.student.id}/confirm-payment`, { method: 'POST', body: { sessionId: 'cs_test_1' } });
    assert.equal(unpaid.body.student.status, 'pending_payment');
    s.stripe.checkout.pay('cs_test_1');
    const paid = await s.api(`/academy/students/${body.student.id}/confirm-payment`, { method: 'POST', body: { sessionId: 'cs_test_1' } });
    assert.equal(paid.body.student.status, 'enrolled');
    const wrong = await s.api(`/academy/students/${body.student.id}/confirm-payment`, { method: 'POST', body: { sessionId: 'cs_other' } });
    assert.equal(wrong.body.student.status, 'enrolled'); // already paid: nothing to check
  } finally {
    await s.close();
  }
});

test('demo mode without Stripe enrols straight away; validation errors are clear', async () => {
  const s = setup({ env: { STRIPE_SECRET_KEY: '' } });
  try {
    const student = await enrolDemo(s);
    assert.equal(student.status, 'enrolled');
    assert.equal(s.stripe.calls.checkoutSessions.length, 0);

    const bad = await s.api('/academy/enroll', { method: 'POST', body: { name: 'X', githubLogin: 'not valid!' } });
    assert.equal(bad.status, 400);
    const senior = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Priya', githubLogin: 'priya-dev' } });
    assert.equal(senior.status, 400);
  } finally {
    await s.close();
  }
});

test('full journey: lessons, mentored PRs, assessment, then paid client reviews as a junior', async () => {
  const s = setup({ env: { STRIPE_SECRET_KEY: '' } });
  try {
    const st = await enrolDemo(s);

    // Not eligible yet.
    let assess = await s.api(`/academy/students/${st.id}/assess`, { method: 'POST', body: { mentorId: MENTOR, passed: true } });
    assert.equal(assess.status, 400);

    await finishLessons(s, st.id);

    // Submission checks.
    const wrongRepo = await s.api(`/academy/students/${st.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: 'https://github.com/vitejs/vite/pull/1' } });
    assert.equal(wrongRepo.status, 400);
    const notPr = await s.api(`/academy/students/${st.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: 'https://github.com/PrasannaTheBest/CodeGuild/issues/1' } });
    assert.equal(notPr.status, 400);

    // Changes requested → resubmit → approve → merged.
    const c = await s.api(`/academy/students/${st.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: 'https://github.com/PrasannaTheBest/CodeGuild/pull/10/' } });
    assert.equal(c.body.pr_url, 'https://github.com/PrasannaTheBest/CodeGuild/pull/10');
    const dup = await s.api(`/academy/students/${st.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: 'https://github.com/prasannathebest/codeguild/pull/10' } });
    assert.equal(dup.status, 409);
    const noFeedback = await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'changes' } });
    assert.equal(noFeedback.status, 400);
    const junior = await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: 3, decision: 'approve' } });
    assert.equal(junior.status, 400, 'juniors cannot mentor');
    const changes = await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'changes', feedback: 'Add a test' } });
    assert.equal(changes.body.status, 'changes_requested');
    const early = await s.api(`/academy/contributions/${c.body.id}/mark-merged`, { method: 'POST', body: { mentorId: MENTOR } });
    assert.equal(early.status, 400);
    const resub = await s.api(`/academy/contributions/${c.body.id}/resubmit`, { method: 'POST', body: { studentId: st.id } });
    assert.equal(resub.body.status, 'submitted');
    await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'approve' } });
    const twice = await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'approve' } });
    assert.equal(twice.status, 400, 'an approved PR is not reviewed (or paid) twice');
    await s.api(`/academy/contributions/${c.body.id}/mark-merged`, { method: 'POST', body: { mentorId: MENTOR } });

    await mergedPr(s, st.id, 11);
    let detail = await s.api(`/academy/students/${st.id}`);
    assert.equal(detail.body.student.progress.merged, 2);
    assert.equal(detail.body.student.progress.eligible_for_assessment, false);
    await mergedPr(s, st.id, 12, 2);

    detail = await s.api(`/academy/students/${st.id}`);
    assert.equal(detail.body.student.progress.eligible_for_assessment, true);
    const mentorView = await s.api(`/academy/mentors/${MENTOR}`);
    assert.deepEqual(mentorView.body.candidates.map((x) => x.id), [st.id]);

    // Fail, then pass.
    assess = await s.api(`/academy/students/${st.id}/assess`, { method: 'POST', body: { mentorId: MENTOR, passed: false, feedback: 'Review missed the SQL injection' } });
    assert.equal(assess.body.certified, false);
    assess = await s.api(`/academy/students/${st.id}/assess`, { method: 'POST', body: { mentorId: MENTOR, passed: true, feedback: 'Solid' } });
    assert.equal(assess.body.certified, true);
    const again = await s.api(`/academy/students/${st.id}/assess`, { method: 'POST', body: { mentorId: MENTOR, passed: true } });
    assert.equal(again.status, 400);

    // Mentor earnings: 4 PR reviews (1 changes + 3 approvals) × $5 + 2 assessments × $10.
    const m = await s.api(`/academy/mentors/${MENTOR}`);
    assert.equal(m.body.stats.reviews, 4);
    assert.equal(m.body.stats.assessments, 2);
    assert.equal(m.body.stats.earned_cents, 4 * 500 + 2 * 1000);

    // The new junior can now be added to a paid client review.
    const reviewerId = assess.body.reviewerId;
    const overview = await s.api('/overview');
    assert.ok(overview.body.reviewers.some((r) => r.id === reviewerId && r.level === 'junior'));
    await s.github('pull_request', prOpened(500));
    await s.accept(500);
    const review = s.db.prepare('SELECT id, reviewer_id FROM reviews WHERE pr_number = 500').get();
    const assigned = await s.api(`/reviews/${review.id}/junior`, {
      method: 'POST', body: { seniorId: review.reviewer_id, juniorId: reviewerId, sharePct: 25 },
    });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  } finally {
    await s.close();
  }
});

test('merges are verified on GitHub: author and merged state are checked', async () => {
  const responses = {
    '/pulls/20': { status: 200, body: { merged: true, state: 'closed', user: { login: 'Neha-Learns' } } },
    '/pulls/21': { status: 200, body: { merged: false, state: 'open', user: { login: 'neha-learns' } } },
    '/pulls/22': { status: 200, body: { merged: true, state: 'closed', user: { login: 'someone-else' } } },
    '/pulls/23': { status: 404, body: { message: 'Not Found' } },
  };
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    const key = Object.keys(responses).find((k) => url.endsWith(k));
    const r = responses[key];
    return { ok: r.status < 400, status: r.status, json: async () => r.body };
  };
  const s = setup({ env: { STRIPE_SECRET_KEY: '' }, fetchImpl });
  try {
    const st = await enrolDemo(s);
    const ids = {};
    for (const n of [20, 21, 22, 23]) {
      const c = await s.api(`/academy/students/${st.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: `https://github.com/PrasannaTheBest/CodeGuild/pull/${n}` } });
      ids[n] = c.body.id;
    }
    const ok = await s.api(`/academy/contributions/${ids[20]}/verify`, { method: 'POST' });
    assert.equal(ok.body.verified, true);
    assert.equal(ok.body.contribution.merge_source, 'github');
    assert.equal(seen[0], 'https://api.github.com/repos/PrasannaTheBest/CodeGuild/pulls/20');

    const open = await s.api(`/academy/contributions/${ids[21]}/verify`, { method: 'POST' });
    assert.deepEqual([open.body.verified, open.body.reason], [false, 'Not merged yet']);
    const other = await s.api(`/academy/contributions/${ids[22]}/verify`, { method: 'POST' });
    assert.equal(other.body.verified, false);
    assert.match(other.body.reason, /someone-else/);
    const missing = await s.api(`/academy/contributions/${ids[23]}/verify`, { method: 'POST' });
    assert.equal(missing.body.verified, false);
  } finally {
    await s.close();
  }
});

test('outside demo mode, mentors cannot mark merges by hand', async () => {
  const s = setup({ env: { DEMO_MODE: 'false' } });
  try {
    const { body } = await s.api('/academy/enroll', { method: 'POST', body: { name: 'Neha', githubLogin: 'neha-learns' } });
    s.stripe.checkout.pay('cs_test_1');
    await s.api(`/academy/students/${body.student.id}/confirm-payment`, { method: 'POST', body: {} });
    const c = await s.api(`/academy/students/${body.student.id}/contributions`, { method: 'POST', body: { taskId: 1, prUrl: 'https://github.com/PrasannaTheBest/CodeGuild/pull/30' } });
    await s.api(`/academy/contributions/${c.body.id}/review`, { method: 'POST', body: { mentorId: MENTOR, decision: 'approve' } });
    const manual = await s.api(`/academy/contributions/${c.body.id}/mark-merged`, { method: 'POST', body: { mentorId: MENTOR } });
    assert.equal(manual.status, 403);
  } finally {
    await s.close();
  }
});

test('mentors can add tasks to the board', async () => {
  const s = setup();
  try {
    const bad = await s.api('/academy/tasks', { method: 'POST', body: { mentorId: MENTOR, repo: 'nope', title: 'x', url: 'https://github.com/a/b/issues/1', difficulty: 'beginner' } });
    assert.equal(bad.status, 400);
    const ok = await s.api('/academy/tasks', { method: 'POST', body: { mentorId: MENTOR, repo: 'expressjs/express', title: 'Fix a docs typo', url: 'https://github.com/expressjs/express/issues/1', difficulty: 'beginner' } });
    assert.equal(ok.status, 200);
    const overview = await s.api('/academy/overview');
    assert.ok(overview.body.tasks.some((t) => t.repo === 'expressjs/express'));
  } finally {
    await s.close();
  }
});
