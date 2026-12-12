import express from 'express';
import { resetAcademy } from '../db.js';

/** /api/academy: enrolment (Stripe Checkout), lessons, mentored open-source PRs and certification. */
export function createAcademyRouter({ academy, config }) {
  const router = express.Router();
  router.use(express.json());
  const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const origin = (req) => `${req.protocol}://${req.get('host')}`;

  router.get('/overview', (_req, res) => res.json(academy.overview()));
  router.get('/students/:id', (req, res) => res.json(academy.studentDetail(req.params.id)));
  router.get('/mentors/:id', (req, res) => res.json(academy.mentorDetail(req.params.id)));

  router.post('/enroll', asyncRoute(async (req, res) => {
    const { name, githubLogin, email } = req.body ?? {};
    res.json(await academy.enroll({ name, githubLogin, email, origin: origin(req) }));
  }));

  router.post('/students/:id/confirm-payment', asyncRoute(async (req, res) => {
    res.json(await academy.confirmPayment(req.params.id, req.body?.sessionId));
  }));

  router.post('/students/:id/lessons/:lessonId/complete', (req, res) => {
    res.json(academy.completeLesson(req.params.id, req.params.lessonId));
  });

  router.post('/students/:id/contributions', (req, res) => {
    res.json(academy.submitContribution(req.params.id, req.body ?? {}));
  });

  router.post('/contributions/:id/resubmit', (req, res) => {
    res.json(academy.resubmitContribution(req.params.id, req.body ?? {}));
  });

  router.post('/contributions/:id/review', (req, res) => {
    res.json(academy.reviewContribution(req.params.id, req.body ?? {}));
  });

  router.post('/contributions/:id/verify', asyncRoute(async (req, res) => {
    res.json(await academy.verifyMerged(req.params.id));
  }));

  router.post('/contributions/:id/mark-merged', (req, res) => {
    res.json(academy.confirmMergedByMentor(req.params.id, req.body ?? {}));
  });

  router.post('/students/:id/assess', (req, res) => {
    res.json(academy.assess(req.params.id, req.body ?? {}));
  });

  router.post('/tasks', (req, res) => res.json(academy.addTask(req.body ?? {})));

  if (config.demoMode) {
    router.post('/demo/reset', (_req, res) => {
      resetAcademy(academy.db);
      res.json({ ok: true });
    });
  }

  return router;
}
