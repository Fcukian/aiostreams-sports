import { Router } from 'express';
import {
  CHART_KINDS,
  forgetYouTubeAccount,
  keepYouTubeAccount,
  musicChart,
  youTubeAccount,
  YouTubeAccountSchema,
} from '@aiostreams/core';
import { jf, type JellyfinRequestContext } from './context.js';

/*
 * The YouTube account each profile signed in to, so it follows the profile to
 * every device. The apps talk to YouTube themselves; nothing plays through here.
 */
const router: Router = Router({ mergeParams: true });

// By the profile itself, as one that shares the owner's history still has its own account.
const accountOf = (ctx: JellyfinRequestContext) => ({
  uuid: ctx.uuid,
  profile: ctx.profile.id,
});

router.use('/AIOStreams/YouTube/Account', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

router.get(
  '/AIOStreams/YouTube/Account',
  jf(async (_req, res, ctx) => {
    // A key goes to a tool, which has no use for someone's account.
    res.json({
      account: ctx.apiKey ? null : await youTubeAccount(accountOf(ctx)),
    });
  })
);

router.post(
  '/AIOStreams/YouTube/Account',
  jf(async (req, res, ctx) => {
    const account = YouTubeAccountSchema.safeParse(req.body);
    if (ctx.apiKey || !account.success) {
      res
        .status(ctx.apiKey ? 403 : 400)
        .json({ Message: 'Not a YouTube account' });
      return;
    }
    await keepYouTubeAccount(accountOf(ctx), account.data);
    res.status(204).end();
  })
);

router.delete(
  '/AIOStreams/YouTube/Account',
  jf(async (_req, res, ctx) => {
    if (!ctx.apiKey) await forgetYouTubeAccount(accountOf(ctx));
    res.status(204).end();
  })
);

/** Names and covers alone, which each app then finds in YouTube Music. */
router.get(
  '/AIOStreams/Music/Charts/:kind',
  jf(async (req, res) => {
    const kind = CHART_KINDS.find((name) => name === req.params.kind);
    const country = String(req.query.country ?? '').toLowerCase();
    if (!kind || !/^[a-z]{2}$/.test(country)) {
      res.status(400).json({ Message: 'Not a chart' });
      return;
    }
    res.json({ entries: await musicChart(kind, country) });
  })
);

export default router;
