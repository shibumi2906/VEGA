import { randomUUID } from 'node:crypto';
import type { PoolClient } from '@vega/persistence';
import { Projects } from '../../projects/service.js';
import type { Actor } from '../../identity/service.js';
export class Notifications {
  constructor(readonly projects: Projects) {}
  async enqueue(
    c: PoolClient,
    input: {
      organizationId: string;
      projectId: string;
      workId?: string;
      recipientId: string;
      eventId: string;
      kind: 'task_assigned' | 'mentioned';
      taskId?: string;
      replyId?: string;
    },
  ) {
    await c.query(
      'INSERT INTO editorial_notifications(id,organization_id,project_id,work_id,recipient_id,event_id,kind,task_id,reply_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING',
      [
        randomUUID(),
        input.organizationId,
        input.projectId,
        input.workId ?? null,
        input.recipientId,
        input.eventId,
        input.kind,
        input.taskId ?? null,
        input.replyId ?? null,
      ],
    );
  }
  async visible(actor: Actor, projectId: string, workId: string | null) {
    return this.projects.access.check(this.projects.principal(actor), 'works.read', {
      organizationId: actor.organizationId,
      projectId,
      ...(workId ? { workId } : {}),
    });
  }
  async list(actor: Actor) {
    return this.projects.run(actor, async (c) => {
      const rows = (
        await c.query<{
          id: string;
          project_id: string;
          work_id: string | null;
          kind: string;
          task_id: string | null;
          reply_id: string | null;
          read_at: Date | null;
          mail_state: string;
        }>(
          'SELECT id,project_id,work_id,kind,task_id,reply_id,read_at,mail_state FROM editorial_notifications WHERE recipient_id=$1 ORDER BY id DESC LIMIT 100',
          [actor.userId],
        )
      ).rows;
      const items = [];
      for (const row of rows)
        if (await this.visible(actor, row.project_id, row.work_id)) items.push(row);
      return { items };
    });
  }
  async settings(actor: Actor, emailEnabled?: boolean) {
    return this.projects.run(actor, async (c) => {
      if (emailEnabled !== undefined)
        await c.query(
          'INSERT INTO notification_settings(organization_id,user_id,email_enabled) VALUES($1,$2,$3) ON CONFLICT(organization_id,user_id) DO UPDATE SET email_enabled=EXCLUDED.email_enabled',
          [actor.organizationId, actor.userId, emailEnabled],
        );
      return {
        emailEnabled:
          (
            await c.query<{ email_enabled: boolean }>(
              'SELECT email_enabled FROM notification_settings WHERE user_id=$1',
              [actor.userId],
            )
          ).rows[0]?.email_enabled ?? false,
      };
    });
  }
  async read(actor: Actor, id: string) {
    await this.projects.run(actor, (c) =>
      c.query(
        'UPDATE editorial_notifications SET read_at=clock_timestamp() WHERE id=$1 AND recipient_id=$2',
        [id, actor.userId],
      ),
    );
    return { id };
  }
  async deliver(actor: Actor) {
    // Claim commits before SMTP. An uncertain SMTP result is never automatically sent twice.
    const claimed = await this.projects.run(actor, async (c) => {
      const rows = (
        await c.query<{ id: string; project_id: string; work_id: string | null }>(
          "SELECT id,project_id,work_id FROM editorial_notifications WHERE recipient_id=$1 AND mail_state='pending' ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED",
          [actor.userId],
        )
      ).rows;
      const enabled = (
        await c.query<{ email_enabled: boolean }>(
          'SELECT email_enabled FROM notification_settings WHERE user_id=$1',
          [actor.userId],
        )
      ).rows[0]?.email_enabled;
      const email = (
        await c.query<{ email: string }>("SELECT email FROM users WHERE id=$1 AND state='active'", [
          actor.userId,
        ])
      ).rows[0]?.email;
      const sent = [];
      for (const row of rows) {
        const allowed =
          enabled && email && (await this.visible(actor, row.project_id, row.work_id));
        await c.query('UPDATE editorial_notifications SET mail_state=$2 WHERE id=$1', [
          row.id,
          allowed ? 'sending' : 'suppressed',
        ]);
        if (allowed) sent.push({ ...row, email: email! });
      }
      return sent;
    });
    let delivered = 0;
    for (const n of claimed) {
      let state = 'sent';
      try {
        await this.projects.identity.mail.send({
          to: n.email,
          subject: 'VEGA: новое уведомление',
          text:
            'В VEGA есть новое редакционное уведомление. Войдите в приложение для просмотра.\n' +
            this.projects.identity.config.publicOrigin,
        });
        delivered++;
      } catch {
        state = 'reconciliation_required';
      }
      await this.projects.run(actor, (c) =>
        c.query(
          'UPDATE editorial_notifications SET mail_state=$2 WHERE id=$1 AND recipient_id=$3',
          [n.id, state, actor.userId],
        ),
      );
    }
    return { delivered };
  }
}
