import { tx } from './db.js';
import { ReviewError } from './reviews.js';

/**
 * CodeGuild Academy: newcomers pay for a guided track, learn on real open-source
 * projects with a senior mentor, get certified, and then join paid client reviews
 * as junior helpers.
 *
 * Certification needs: every lesson completed, `requiredMerges` pull requests
 * merged into open-source projects, and a passed final assessment graded by a
 * senior. Passing creates a junior reviewer account for the student.
 */

export const LESSONS = [
  {
    id: 'open-source-basics',
    title: 'How open source works',
    minutes: 20,
    summary: 'Maintainers, licences and the unwritten rules of contributing to someone else’s project.',
    points: [
      'Read README, CONTRIBUTING and CODE_OF_CONDUCT before you touch code.',
      'Licences decide how code may be reused: MIT and Apache-2.0 are permissive, GPL is copyleft.',
      'Maintainers are volunteers: comment on an issue and wait for a go-ahead before starting.',
      'Look for labels such as “good first issue” and “help wanted”.',
    ],
    checkpoint: 'Find a project you use, read its CONTRIBUTING file and note three rules it asks contributors to follow.',
  },
  {
    id: 'git-workflow',
    title: 'Git and GitHub workflow',
    minutes: 35,
    summary: 'Fork, branch, commit and keep your branch up to date without breaking anything.',
    points: [
      'Fork the repository, clone your fork, add the original as the “upstream” remote.',
      'One branch per change; never commit straight to main.',
      'Small commits with clear messages: what changed and why.',
      'Rebase on upstream/main before opening a pull request, and resolve conflicts locally.',
    ],
    checkpoint: 'Fork a repository, create a branch, make a commit and push it to your fork.',
  },
  {
    id: 'great-pull-requests',
    title: 'Writing a pull request maintainers want to merge',
    minutes: 25,
    summary: 'Scope, description and tests: what makes a PR easy to review.',
    points: [
      'Link the issue (“Fixes #123”) and explain the problem before the solution.',
      'Keep it small: one concern per pull request.',
      'Add or update tests, and run the project’s checks before pushing.',
      'Include screenshots for UI changes and say how you tested.',
    ],
    checkpoint: 'Write the description for a PR you plan to open, using the project’s template if it has one.',
  },
  {
    id: 'reading-code',
    title: 'Reading code you did not write',
    minutes: 30,
    summary: 'Find your way around a large codebase quickly.',
    points: [
      'Start from an entry point (main, routes, CLI) and follow one request end to end.',
      'Use search: find where a function is defined and every place it is called.',
      'Run the tests first; a failing test is a map of what the code is meant to do.',
      'Read the history: git log and git blame explain why code looks the way it does.',
    ],
    checkpoint: 'Trace one feature of your chosen project from its entry point and write five lines on how it works.',
  },
  {
    id: 'code-review',
    title: 'Giving a useful code review',
    minutes: 30,
    summary: 'What seniors look for, and how to say it kindly and clearly.',
    points: [
      'Check correctness first: edge cases, error handling, concurrency, security.',
      'Then readability and tests; style nits last, and marked as optional.',
      'Ask questions instead of giving orders; explain the reason behind each comment.',
      'Approve when it is good enough, not when it is how you would have written it.',
    ],
    checkpoint: 'Review an open pull request in your chosen project and write three comments (do not post them).',
  },
  {
    id: 'tests-and-ci',
    title: 'Tests and continuous integration',
    minutes: 25,
    summary: 'Make sure your change works and keeps working.',
    points: [
      'Unit tests check one piece; integration tests check pieces working together.',
      'Write the failing test first when fixing a bug, then make it pass.',
      'CI runs the checks on every push: read its logs when it fails, do not just re-run it.',
      'Never weaken or delete a test to make CI green.',
    ],
    checkpoint: 'Run your chosen project’s test suite locally and fix one failing step in your setup.',
  },
];

const LESSON_IDS = new Set(LESSONS.map((l) => l.id));

const SEED_TASKS = [
  {
    repo: 'PrasannaTheBest/CodeGuild',
    title: 'Add a dark theme toggle to the dashboards',
    url: 'https://github.com/PrasannaTheBest/CodeGuild/issues',
    difficulty: 'beginner',
  },
  {
    repo: 'PrasannaTheBest/CodeGuild',
    title: 'Add tests for formatDuration edge cases (0 ms, days)',
    url: 'https://github.com/PrasannaTheBest/CodeGuild/issues',
    difficulty: 'beginner',
  },
  {
    repo: 'PrasannaTheBest/CodeGuild',
    title: 'Link each credit note to its Stripe PDF on the client dashboard',
    url: 'https://github.com/PrasannaTheBest/CodeGuild/issues',
    difficulty: 'intermediate',
  },
  {
    repo: 'freeCodeCamp/freeCodeCamp',
    title: 'Pick a “first timers only” issue',
    url: 'https://github.com/freeCodeCamp/freeCodeCamp/issues?q=is%3Aissue+is%3Aopen+label%3A%22first+timers+only%22',
    difficulty: 'beginner',
  },
  {
    repo: 'vitejs/vite',
    title: 'Pick a documentation issue',
    url: 'https://github.com/vitejs/vite/issues?q=is%3Aissue+is%3Aopen+label%3Adocumentation',
    difficulty: 'intermediate',
  },
];

const GITHUB_LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const PR_URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;

export function parsePrUrl(url) {
  const m = PR_URL.exec(String(url ?? '').trim());
  if (!m) return null;
  return { owner: m[1], repo: m[2], number: Number(m[3]), fullName: `${m[1]}/${m[2]}` };
}

/** Insert the starter task board once. */
export function seedAcademyTasks(db, now) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM academy_tasks').get();
  if (n > 0) return false;
  const add = db.prepare('INSERT INTO academy_tasks (repo, title, url, difficulty, created_at) VALUES (?, ?, ?, ?, ?)');
  tx(db, () => SEED_TASKS.forEach((t) => add.run(t.repo, t.title, t.url, t.difficulty, now)));
  return true;
}

export function createAcademy({ db, stripe, config, now = Date.now, fetchImpl = globalThis.fetch, log = console }) {
  const cfg = config.academy;

  const q = {
    student: db.prepare('SELECT * FROM students WHERE id = ?'),
    studentByLogin: db.prepare('SELECT * FROM students WHERE github_login = ?'),
    studentBySession: db.prepare('SELECT * FROM students WHERE checkout_session_id = ?'),
    reviewer: db.prepare('SELECT * FROM reviewers WHERE id = ?'),
    reviewerByLogin: db.prepare('SELECT * FROM reviewers WHERE github_login = ?'),
    task: db.prepare('SELECT * FROM academy_tasks WHERE id = ?'),
    contribution: db.prepare('SELECT * FROM contributions WHERE id = ?'),
    lessonsDone: db.prepare('SELECT lesson_id, completed_at FROM lesson_progress WHERE student_id = ?'),
    mergedCount: db.prepare("SELECT COUNT(*) AS n FROM contributions WHERE student_id = ? AND status = 'merged'"),
  };

  function getStudent(id) {
    const s = q.student.get(Number(id));
    if (!s) throw new ReviewError('Student not found', 404);
    return s;
  }

  function requireActive(student) {
    if (student.status === 'pending_payment') throw new ReviewError('Finish paying the course fee first', 402);
  }

  function requireMentor(mentorId) {
    const m = q.reviewer.get(Number(mentorId));
    if (!m || m.level !== 'senior' || !m.active) throw new ReviewError('Only an active senior reviewer can mentor');
    return m;
  }

  function leastLoadedMentor() {
    return db.prepare(`
      SELECT r.id FROM reviewers r
      LEFT JOIN students s ON s.mentor_id = r.id AND s.status != 'certified'
      WHERE r.level = 'senior' AND r.active = 1
      GROUP BY r.id ORDER BY COUNT(s.id), r.id LIMIT 1`).get()?.id ?? null;
  }

  function progress(student) {
    const done = q.lessonsDone.all(student.id).filter((l) => LESSON_IDS.has(l.lesson_id));
    const merged = q.mergedCount.get(student.id).n;
    const lessonsComplete = done.length >= LESSONS.length;
    const mergesComplete = merged >= cfg.requiredMerges;
    return {
      lessons_done: done.length,
      lessons_total: LESSONS.length,
      merged,
      merges_required: cfg.requiredMerges,
      paid: student.status !== 'pending_payment',
      eligible_for_assessment: student.status === 'enrolled' && lessonsComplete && mergesComplete,
      certified: student.status === 'certified',
    };
  }

  function addEarning({ mentorId, studentId, contributionId = null, kind, amount }) {
    if (amount <= 0) return;
    db.prepare(`INSERT INTO mentor_earnings (mentor_id, student_id, contribution_id, kind, amount_cents, created_at)
                VALUES (?, ?, ?, ?, ?, ?)`).run(mentorId, studentId, contributionId, kind, amount, now());
  }

  function markPaid(student, paymentRef) {
    if (student.status !== 'pending_payment') return q.student.get(student.id);
    db.prepare(`UPDATE students SET status = 'enrolled', paid_at = ?, payment_ref = ? WHERE id = ? AND status = 'pending_payment'`)
      .run(now(), paymentRef, student.id);
    log.info?.(`[academy] ${student.github_login} enrolled (${paymentRef})`);
    return q.student.get(student.id);
  }

  // ---------- Enrolment and payment ----------

  /**
   * Create (or reuse) a student awaiting payment. With Stripe configured, returns a
   * Checkout URL for the course fee; in demo mode without Stripe, enrols straight away.
   */
  async function enroll({ name, githubLogin, email, origin }) {
    name = String(name ?? '').trim();
    githubLogin = String(githubLogin ?? '').trim().replace(/^@/, '');
    email = String(email ?? '').trim();
    if (!name || name.length > 80) throw new ReviewError('Enter your name');
    if (!GITHUB_LOGIN.test(githubLogin)) throw new ReviewError('Enter a valid GitHub username');
    if (email && !EMAIL.test(email)) throw new ReviewError('Enter a valid email address');
    const existingReviewer = q.reviewerByLogin.get(githubLogin);
    if (existingReviewer?.level === 'senior') throw new ReviewError('This GitHub account is already a senior reviewer');

    let student = q.studentByLogin.get(githubLogin);
    if (student && student.status !== 'pending_payment') {
      throw new ReviewError('This GitHub account is already enrolled', 409);
    }
    if (!student) {
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO students (name, github_login, email, fee_cents, currency, mentor_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(name, githubLogin, email || null, cfg.courseFeeCents, cfg.currency,
        leastLoadedMentor(), now());
      student = q.student.get(lastInsertRowid);
    } else {
      db.prepare('UPDATE students SET name = ?, email = ? WHERE id = ?').run(name, email || null, student.id);
      student = q.student.get(student.id);
    }

    if (!config.stripe.secretKey) {
      if (!config.demoMode) throw new ReviewError('Payments are not configured', 503);
      return { student: markPaid(student, 'demo'), checkoutUrl: null };
    }

    const base = config.publicUrl || origin;
    if (!base) throw new ReviewError('PUBLIC_URL is not configured', 500);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{
        quantity: 1,
        price_data: {
          currency: student.currency,
          unit_amount: student.fee_cents,
          product_data: {
            name: 'CodeGuild Academy: open-source review track',
            description: 'Guided lessons, mentored open-source pull requests and a certification assessment.',
          },
        },
      }],
      customer_email: student.email || undefined,
      // Required by Stripe for international payments to accounts in India.
      billing_address_collection: 'required',
      client_reference_id: String(student.id),
      metadata: { kind: 'academy_enrollment', student_id: String(student.id), github_login: student.github_login },
      payment_intent_data: { description: `CodeGuild Academy enrolment: @${student.github_login}` },
      success_url: `${base}/academy?student=${student.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/academy?student=${student.id}&cancelled=1`,
    });
    db.prepare('UPDATE students SET checkout_session_id = ? WHERE id = ?').run(session.id, student.id);
    return { student: q.student.get(student.id), checkoutUrl: session.url };
  }

  /** Called when a Checkout Session completes (webhook) or when the student returns from Checkout. */
  function applyCheckoutSession(session) {
    if (session?.metadata?.kind !== 'academy_enrollment') return { ignored: 'not_academy' };
    const student = q.studentBySession.get(session.id) ?? q.student.get(Number(session.metadata.student_id));
    if (!student) return { ignored: 'unknown_student' };
    if (session.payment_status !== 'paid') return { ignored: `payment_${session.payment_status}`, student };
    const ref = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? session.id;
    return { student: markPaid(student, ref) };
  }

  async function confirmPayment(studentId, sessionId) {
    const student = getStudent(studentId);
    if (student.status !== 'pending_payment') return { student };
    const id = sessionId || student.checkout_session_id;
    if (!id || !config.stripe.secretKey) return { student };
    if (student.checkout_session_id && id !== student.checkout_session_id) throw new ReviewError('Checkout session does not match');
    const session = await stripe.checkout.sessions.retrieve(id);
    return applyCheckoutSession(session);
  }

  // ---------- Learning ----------

  function completeLesson(studentId, lessonId) {
    const student = getStudent(studentId);
    requireActive(student);
    if (!LESSON_IDS.has(lessonId)) throw new ReviewError('Lesson not found', 404);
    db.prepare('INSERT OR IGNORE INTO lesson_progress (student_id, lesson_id, completed_at) VALUES (?, ?, ?)')
      .run(student.id, lessonId, now());
    return progress(student);
  }

  function submitContribution(studentId, { taskId, prUrl }) {
    const student = getStudent(studentId);
    requireActive(student);
    const task = q.task.get(Number(taskId));
    if (!task || !task.active) throw new ReviewError('Task not found', 404);
    const pr = parsePrUrl(prUrl);
    if (!pr) throw new ReviewError('Paste a GitHub pull request link, like https://github.com/owner/repo/pull/123');
    if (pr.fullName.toLowerCase() !== task.repo.toLowerCase()) {
      throw new ReviewError(`This task is for ${task.repo}; the pull request is in ${pr.fullName}`);
    }
    const url = `https://github.com/${pr.fullName}/pull/${pr.number}`;
    if (db.prepare('SELECT 1 FROM contributions WHERE pr_url = ?').get(url)) {
      throw new ReviewError('This pull request has already been submitted', 409);
    }
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO contributions (student_id, task_id, pr_url, mentor_id, submitted_at) VALUES (?, ?, ?, ?, ?)`)
      .run(student.id, task.id, url, student.mentor_id, now());
    return q.contribution.get(lastInsertRowid);
  }

  /** After changes were requested, the student pushes fixes and asks for another review. */
  function resubmitContribution(id, { studentId }) {
    const c = q.contribution.get(Number(id));
    if (!c || c.student_id !== Number(studentId)) throw new ReviewError('Contribution not found', 404);
    if (c.status !== 'changes_requested') throw new ReviewError('Only pull requests with requested changes can be resubmitted');
    db.prepare(`UPDATE contributions SET status = 'submitted', submitted_at = ? WHERE id = ?`).run(now(), c.id);
    return q.contribution.get(c.id);
  }

  // ---------- Mentoring ----------

  function getContribution(id) {
    const c = q.contribution.get(Number(id));
    if (!c) throw new ReviewError('Contribution not found', 404);
    return c;
  }

  /** Senior feedback on a student's pull request. Each review earns the mentor a fee. */
  function reviewContribution(id, { mentorId, decision, feedback }) {
    const mentor = requireMentor(mentorId);
    const c = getContribution(id);
    if (c.status !== 'submitted') throw new ReviewError('Only pull requests waiting for review can be reviewed');
    if (!['approve', 'changes'].includes(decision)) throw new ReviewError('Decision must be approve or changes');
    const text = String(feedback ?? '').trim().slice(0, 2000);
    if (decision === 'changes' && !text) throw new ReviewError('Say what needs to change');
    return tx(db, () => {
      db.prepare('UPDATE contributions SET status = ?, mentor_id = ?, feedback = ?, reviewed_at = ? WHERE id = ?')
        .run(decision === 'approve' ? 'approved' : 'changes_requested', mentor.id, text || null, now(), c.id);
      addEarning({ mentorId: mentor.id, studentId: c.student_id, contributionId: c.id, kind: 'pr_review', amount: cfg.mentorReviewFeeCents });
      return q.contribution.get(c.id);
    });
  }

  function markMerged(c, source) {
    db.prepare(`UPDATE contributions SET status = 'merged', merged_at = ?, merge_source = ? WHERE id = ?`).run(now(), source, c.id);
    return q.contribution.get(c.id);
  }

  /**
   * Check on GitHub that the pull request was merged and was opened by the student.
   * Uses the public API (no token needed for public repositories).
   */
  async function verifyMerged(id) {
    const c = getContribution(id);
    if (c.status === 'merged') return { contribution: c, verified: true };
    const student = getStudent(c.student_id);
    const pr = parsePrUrl(c.pr_url);
    const headers = { accept: 'application/vnd.github+json', 'user-agent': 'codeguild-academy', 'x-github-api-version': '2022-11-28' };
    if (config.github.token) headers.authorization = `Bearer ${config.github.token}`;
    let res;
    try {
      res = await fetchImpl(`https://api.github.com/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`, { headers });
    } catch (err) {
      throw new ReviewError(`Could not reach GitHub: ${err.message}`, 502);
    }
    if (res.status === 404) return { contribution: c, verified: false, reason: 'Pull request not found on GitHub' };
    if (!res.ok) throw new ReviewError(`GitHub answered ${res.status}; try again later`, 502);
    const data = await res.json();
    const author = data?.user?.login ?? '';
    if (author.toLowerCase() !== student.github_login.toLowerCase()) {
      return { contribution: c, verified: false, reason: `Opened by @${author}, not @${student.github_login}` };
    }
    if (!data.merged) return { contribution: c, verified: false, reason: data.state === 'closed' ? 'Closed without merging' : 'Not merged yet' };
    return { contribution: markMerged(c, 'github'), verified: true };
  }

  /** Manual confirmation by a mentor (demo mode only: in production merges are verified on GitHub). */
  function confirmMergedByMentor(id, { mentorId }) {
    if (!config.demoMode) throw new ReviewError('Merges are verified on GitHub', 403);
    requireMentor(mentorId);
    const c = getContribution(id);
    if (c.status === 'merged') return c;
    if (c.status !== 'approved') throw new ReviewError('Approve the pull request before marking it merged');
    return markMerged(c, 'mentor');
  }

  /** Final assessment. Passing certifies the student and creates their junior reviewer account. */
  function assess(studentId, { mentorId, passed, feedback }) {
    const mentor = requireMentor(mentorId);
    const student = getStudent(studentId);
    if (student.status === 'certified') throw new ReviewError('Already certified');
    const p = progress(student);
    if (!p.eligible_for_assessment) {
      throw new ReviewError(`Not eligible yet: needs all ${p.lessons_total} lessons and ${p.merges_required} merged pull requests`);
    }
    const text = String(feedback ?? '').trim().slice(0, 2000) || null;
    return tx(db, () => {
      addEarning({ mentorId: mentor.id, studentId: student.id, kind: 'final_assessment', amount: cfg.mentorAssessmentFeeCents });
      if (!passed) {
        db.prepare('UPDATE students SET final_feedback = ? WHERE id = ?').run(text, student.id);
        return { student: q.student.get(student.id), certified: false };
      }
      let reviewer = q.reviewerByLogin.get(student.github_login);
      if (reviewer?.level === 'senior') throw new ReviewError('This GitHub account is already a senior reviewer');
      if (reviewer) {
        db.prepare('UPDATE reviewers SET active = 1, name = ? WHERE id = ?').run(student.name, reviewer.id);
      } else {
        const { lastInsertRowid } = db.prepare("INSERT INTO reviewers (name, github_login, level) VALUES (?, ?, 'junior')")
          .run(student.name, student.github_login);
        reviewer = { id: lastInsertRowid };
      }
      db.prepare(`UPDATE students SET status = 'certified', certified_at = ?, certified_by = ?, final_feedback = ?, reviewer_id = ?
                  WHERE id = ?`).run(now(), mentor.id, text, reviewer.id, student.id);
      log.info?.(`[academy] ${student.github_login} certified by ${mentor.github_login}`);
      return { student: q.student.get(student.id), certified: true, reviewerId: reviewer.id };
    });
  }

  function addTask({ mentorId, repo, title, url, difficulty }) {
    const mentor = requireMentor(mentorId);
    repo = String(repo ?? '').trim();
    title = String(title ?? '').trim();
    url = String(url ?? '').trim();
    if (!REPO.test(repo)) throw new ReviewError('Repository must look like owner/name');
    if (!title || title.length > 140) throw new ReviewError('Give the task a short title');
    if (!/^https:\/\/github\.com\//i.test(url)) throw new ReviewError('Link to the issue on github.com');
    if (!['beginner', 'intermediate'].includes(difficulty)) throw new ReviewError('Difficulty must be beginner or intermediate');
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO academy_tasks (repo, title, url, difficulty, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(repo, title, url, difficulty, mentor.id, now());
    return q.task.get(lastInsertRowid);
  }

  // ---------- Read models ----------

  function studentSummary(s) {
    const mentor = s.mentor_id ? q.reviewer.get(s.mentor_id) : null;
    return {
      id: s.id,
      name: s.name,
      github_login: s.github_login,
      status: s.status,
      mentor: mentor ? { id: mentor.id, name: mentor.name } : null,
      certified_at: s.certified_at,
      progress: progress(s),
    };
  }

  const CONTRIB_SELECT = `
    SELECT c.*, t.repo AS task_repo, t.title AS task_title, s.name AS student_name, s.github_login AS student_login,
           m.name AS mentor_name
    FROM contributions c
    JOIN academy_tasks t ON t.id = c.task_id
    JOIN students s ON s.id = c.student_id
    LEFT JOIN reviewers m ON m.id = c.mentor_id`;

  function overview() {
    const students = db.prepare('SELECT * FROM students ORDER BY created_at DESC, id DESC').all();
    const earnings = db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS n FROM mentor_earnings').get().n;
    const revenue = students.filter((s) => s.status !== 'pending_payment').reduce((n, s) => n + s.fee_cents, 0);
    return {
      now: now(),
      demoMode: config.demoMode,
      stripeConfigured: !!config.stripe.secretKey,
      course: {
        fee_cents: cfg.courseFeeCents,
        currency: cfg.currency,
        merges_required: cfg.requiredMerges,
        mentor_review_fee_cents: cfg.mentorReviewFeeCents,
        mentor_assessment_fee_cents: cfg.mentorAssessmentFeeCents,
        lessons: LESSONS,
      },
      tasks: db.prepare('SELECT * FROM academy_tasks WHERE active = 1 ORDER BY difficulty, id').all(),
      students: students.map(studentSummary),
      mentors: db.prepare("SELECT id, name, github_login FROM reviewers WHERE level = 'senior' AND active = 1 ORDER BY id").all(),
      stats: {
        students: students.filter((s) => s.status !== 'pending_payment').length,
        certified: students.filter((s) => s.status === 'certified').length,
        merged: db.prepare("SELECT COUNT(*) AS n FROM contributions WHERE status = 'merged'").get().n,
        revenue_cents: revenue,
        mentor_payouts_cents: earnings,
      },
    };
  }

  function studentDetail(id) {
    const s = getStudent(id);
    const done = new Map(q.lessonsDone.all(s.id).map((l) => [l.lesson_id, l.completed_at]));
    const certifiedBy = s.certified_by ? q.reviewer.get(s.certified_by) : null;
    return {
      now: now(),
      student: {
        ...studentSummary(s),
        email: s.email,
        fee_cents: s.fee_cents,
        currency: s.currency,
        paid_at: s.paid_at,
        paid_with: s.payment_ref === 'demo' ? 'demo' : s.payment_ref ? 'stripe' : null,
        final_feedback: s.final_feedback,
        certified_by: certifiedBy ? { id: certifiedBy.id, name: certifiedBy.name } : null,
        reviewer_id: s.reviewer_id,
      },
      lessons: LESSONS.map((l) => ({ id: l.id, title: l.title, completed_at: done.get(l.id) ?? null })),
      contributions: db.prepare(`${CONTRIB_SELECT} WHERE c.student_id = ? ORDER BY c.submitted_at DESC, c.id DESC`).all(s.id),
    };
  }

  function mentorDetail(id) {
    const mentor = requireMentor(id);
    const earnings = db.prepare(`SELECT kind, COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS cents
                                 FROM mentor_earnings WHERE mentor_id = ? GROUP BY kind`).all(mentor.id);
    const byKind = Object.fromEntries(earnings.map((e) => [e.kind, e]));
    const candidates = db.prepare("SELECT * FROM students WHERE status = 'enrolled' ORDER BY id").all()
      .map(studentSummary).filter((s) => s.progress.eligible_for_assessment);
    return {
      now: now(),
      mentor: { id: mentor.id, name: mentor.name, github_login: mentor.github_login },
      stats: {
        earned_cents: earnings.reduce((n, e) => n + e.cents, 0),
        reviews: byKind.pr_review?.n ?? 0,
        assessments: byKind.final_assessment?.n ?? 0,
        mentees: db.prepare("SELECT COUNT(*) AS n FROM students WHERE mentor_id = ? AND status != 'pending_payment'").get(mentor.id).n,
      },
      queue: db.prepare(`${CONTRIB_SELECT} WHERE c.status IN ('submitted', 'approved') ORDER BY c.status DESC, c.submitted_at, c.id`).all(),
      candidates,
      recent: db.prepare(`${CONTRIB_SELECT} WHERE c.status IN ('merged', 'changes_requested') ORDER BY COALESCE(c.merged_at, c.reviewed_at) DESC LIMIT 10`).all(),
    };
  }

  return {
    db,
    enroll,
    applyCheckoutSession,
    confirmPayment,
    completeLesson,
    submitContribution,
    resubmitContribution,
    reviewContribution,
    verifyMerged,
    confirmMergedByMentor,
    assess,
    addTask,
    overview,
    studentDetail,
    mentorDetail,
  };
}
