import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verify GitHub's X-Hub-Signature-256 header against the raw request body. */
export function verifyGithubSignature(secret, rawBody, signatureHeader) {
  if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
  const received = Buffer.from(signatureHeader);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function signGithubPayload(secret, rawBody) {
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
}

const COUNTED_REVIEW_STATES = new Set(['approved', 'changes_requested', 'commented']);

/**
 * Map a GitHub webhook event onto the review lifecycle.
 * Returns a small result object describing what happened (for logs and tests).
 */
export function handleGithubEvent(eventName, payload, { reviews, config, now = Date.now }) {
  const repo = payload?.repository?.full_name;
  if (eventName === 'ping') return { ok: 'pong' };
  if (!repo) return { ignored: 'no_repository' };

  if (eventName === 'pull_request') {
    const pr = payload.pull_request;
    const prNumber = pr?.number ?? payload.number;
    switch (payload.action) {
      case 'opened':
      case 'reopened':
      case 'ready_for_review':
        if (pr?.draft) return { ignored: 'draft' };
        return reviews.open({
          repo,
          prNumber,
          title: pr?.title,
          url: pr?.html_url,
          author: pr?.user?.login,
          openedAt: now(),
        });
      case 'closed':
        return reviews.cancel({ repo, prNumber });
      case 'labeled':
        if (payload.label?.name !== config.pauseLabel) return { ignored: 'other_label' };
        return reviews.pause({ repo, prNumber, at: now() });
      case 'unlabeled':
        if (payload.label?.name !== config.pauseLabel) return { ignored: 'other_label' };
        return reviews.resume({ repo, prNumber, at: now() });
      default:
        return { ignored: `pull_request.${payload.action}` };
    }
  }

  if (eventName === 'pull_request_review') {
    if (payload.action !== 'submitted') return { ignored: `pull_request_review.${payload.action}` };
    const state = String(payload.review?.state ?? '').toLowerCase();
    if (!COUNTED_REVIEW_STATES.has(state)) return { ignored: `review_state_${state}` };
    const submittedAt = Date.parse(payload.review?.submitted_at ?? '');
    return reviews.submit({
      repo,
      prNumber: payload.pull_request?.number,
      reviewerLogin: payload.review?.user?.login,
      state,
      submittedAt: Number.isFinite(submittedAt) ? Math.min(submittedAt, now()) : now(),
    });
  }

  return { ignored: eventName };
}
