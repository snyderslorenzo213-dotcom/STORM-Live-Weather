import express from 'express';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

/**
 * Native capabilities the Android shell exposes through its JavaScript bridge.
 * The web app never pretends to control a phone: it records the user's approval
 * here, then hands execution to the native bridge when one is present.
 */
export const CAPABILITIES = [
  {
    kind: 'open_app',
    title: 'Open an app',
    description: 'Launch an installed app by package name.',
    permission: 'none',
    payloadFields: [{ key: 'packageName', label: 'Package name', placeholder: 'com.whatsapp' }],
  },
  {
    kind: 'open_settings',
    title: 'Open a settings screen',
    description: 'Open Wi-Fi, Bluetooth, battery or app settings.',
    permission: 'none',
    payloadFields: [{ key: 'screen', label: 'Screen', placeholder: 'wifi | bluetooth | battery | apps' }],
  },
  {
    kind: 'create_reminder',
    title: 'Create a reminder',
    description: 'Add a reminder or calendar entry via the Android calendar provider.',
    permission: 'android.permission.WRITE_CALENDAR',
    payloadFields: [
      { key: 'title', label: 'Title', placeholder: 'Call the dentist' },
      { key: 'when', label: 'When', placeholder: '2026-12-01T09:00:00' },
    ],
  },
  {
    kind: 'calendar_event',
    title: 'Add a calendar event',
    description: 'Insert an event into the user’s calendar with explicit approval.',
    permission: 'android.permission.WRITE_CALENDAR',
    payloadFields: [
      { key: 'title', label: 'Title' },
      { key: 'start', label: 'Starts', placeholder: '2026-12-01T09:00:00' },
      { key: 'end', label: 'Ends', placeholder: '2026-12-01T10:00:00' },
    ],
  },
  {
    kind: 'whatsapp_message',
    title: 'Prepare a WhatsApp message',
    description: 'Opens WhatsApp with a prefilled message. You press send — EVA never sends on its own.',
    permission: 'none',
    payloadFields: [
      { key: 'phone', label: 'Phone number', placeholder: '+27…' },
      { key: 'message', label: 'Message' },
    ],
  },
  {
    kind: 'send_sms',
    title: 'Send an SMS',
    description: 'Requires the SMS permission and explicit confirmation.',
    permission: 'android.permission.SEND_SMS',
    payloadFields: [
      { key: 'phone', label: 'Phone number' },
      { key: 'message', label: 'Message' },
    ],
  },
  {
    kind: 'call_contact',
    title: 'Place a call',
    description: 'Opens the dialler with a number — the call itself always needs your confirmation.',
    permission: 'android.permission.CALL_PHONE',
    payloadFields: [{ key: 'phone', label: 'Phone number' }],
  },
  {
    kind: 'notification',
    title: 'Post a notification',
    description: 'Show a local notification where the user allows it.',
    permission: 'android.permission.POST_NOTIFICATIONS',
    payloadFields: [
      { key: 'title', label: 'Title' },
      { key: 'body', label: 'Body' },
    ],
  },
];

router.get(
  '/capabilities',
  requireUser,
  asyncRoute(async (_req, res) => {
    res.json({
      capabilities: CAPABILITIES,
      platformNote:
        'These actions run only inside the EVA Android app through its native bridge. In the browser they are recorded and approved, but cannot be executed.',
    });
  }),
);

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || '').trim();
    const rows = await many(
      `select * from actions where user_id = $1 and ($2 = '' or status = $2) order by created_at desc limit 100`,
      [req.user.id, status],
    );
    res.json({ actions: rows });
  }),
);

router.post(
  '/propose',
  requireUser,
  asyncRoute(async (req, res) => {
    const { kind, payload } = req.body || {};
    const capability = CAPABILITIES.find((c) => c.kind === kind);
    if (!capability) throw badRequest('Unknown action type.');
    const id = uid();
    const title = `${capability.title}${payload?.title ? ` · ${payload.title}` : ''}`;
    await q(
      `insert into actions (id, user_id, kind, title, payload, status) values ($1,$2,$3,$4,$5::jsonb,'pending')`,
      [id, req.user.id, kind, title.slice(0, 200), JSON.stringify(payload || {})],
    );
    await recordAudit(req.user.id, 'action.proposed', { kind });
    res.status(201).json({ action: await one('select * from actions where id = $1', [id]) });
  }),
);

router.post(
  '/:id/decide',
  requireUser,
  asyncRoute(async (req, res) => {
    const decision = req.body?.decision;
    if (!['approve', 'deny'].includes(decision)) throw badRequest('Decision must be approve or deny.');
    const row = await one('select * from actions where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('Action not found.');
    if (row.status !== 'pending') throw badRequest('This action has already been decided.');
    await q(`update actions set status = $1, decided_at = now(), decision_note = $2 where id = $3`, [
      decision === 'approve' ? 'approved' : 'denied',
      String(req.body?.note || '').slice(0, 500),
      row.id,
    ]);
    await recordAudit(req.user.id, `action.${decision}`, { id: row.id, kind: row.kind });
    res.json({ action: await one('select * from actions where id = $1', [row.id]) });
  }),
);

router.post(
  '/:id/result',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from actions where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('Action not found.');
    const status = req.body?.status === 'failed' ? 'failed' : 'completed';
    await q('update actions set status = $1, result = $2::jsonb where id = $3', [
      status,
      JSON.stringify(req.body?.result || {}),
      row.id,
    ]);
    res.json({ ok: true });
  }),
);

export default router;
