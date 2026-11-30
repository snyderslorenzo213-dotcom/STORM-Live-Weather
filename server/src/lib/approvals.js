import { one, q } from '../db.js';
import { uid } from '../crypto.js';
import { AppError } from '../errors.js';

export async function createApproval(userId, kind, title, payload) {
  const id = uid();
  await q(
    `insert into actions (id, user_id, kind, title, payload, status) values ($1,$2,$3,$4,$5::jsonb,'pending')`,
    [id, userId, kind, String(title).slice(0, 200), JSON.stringify(payload || {})],
  );
  return id;
}

/**
 * Verify an approved action matches the request, then mark it executed.
 * Approvals are single-use and scoped to the exact payload they were granted for.
 */
export async function consumeApproval(userId, approvalId, { kind, match = {} }) {
  if (!approvalId) return null;
  const row = await one('select * from actions where id = $1 and user_id = $2', [approvalId, userId]);
  if (!row) throw new AppError(404, 'approval_not_found', 'That approval no longer exists.');
  if (row.status !== 'approved') {
    throw new AppError(403, 'approval_not_granted', 'That action has not been approved.');
  }
  if (kind && row.kind !== kind) throw new AppError(403, 'approval_mismatch', 'Approval does not match this action.');
  for (const [key, value] of Object.entries(match)) {
    if (String(row.payload?.[key] ?? '') !== String(value ?? '')) {
      throw new AppError(403, 'approval_mismatch', 'Approval does not match this request.');
    }
  }
  await q(`update actions set status = 'executed', result = $1::jsonb, decided_at = now() where id = $2`, [
    JSON.stringify({ consumedAt: new Date().toISOString() }),
    row.id,
  ]);
  return row;
}
