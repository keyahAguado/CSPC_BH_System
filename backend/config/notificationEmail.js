import { emailLayout } from './emailLayout.js';
import axios from 'axios';
import crypto from 'crypto';
import { notificationForRole } from './notificationAudience.js';

export const escapeEmailHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function notificationEmailContent(user, message, base) {
    message=notificationForRole(message,user.role).replace(/\s+PHT\b/g,'');
    const url = new URL(base);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid frontend URL');
    const pending = user.role === 'owner' && user.status === 'pending';
    url.pathname = pending ? '/track' : `/${['admin', 'owner', 'student'].includes(user.role) ? user.role : 'student'}/notifications`;
    url.search = ''; url.hash = '';
    // Applicants can check the status with just the reference number (random-format references only)
    const reference = (String(message).match(/\bBH-\d{4}-[A-HJ-NP-Z2-9]{6}\b/) || [])[0];
    if (pending && reference) url.search = new URLSearchParams({ ref: reference }).toString();
    const prefix = String(message).split(':', 1)[0].trim();
    const approval = prefix === 'CONGRATULATIONS' && /\bACCREDITED\b/i.test(message);
    let note = pending
        ? (approval
            ? 'SASO has approved this property. Open Track My Application and verify your registered email to activate your owner account. Activation links expire after seven days; you can request a fresh link from tracking. Your approval does not expire with the link. Activation requires a property that is still approved and accredited.'
            : 'Open Track My Application and verify your registered email to view the current status, SASO feedback, and available actions. Submitting or verifying an application does not activate an owner account.')
        : 'Sign in to view the latest information and any available actions. This email records an event; the system shows the current status.';
    const titles = { 'CHECKOUT REMINDER':'Your planned checkout needs attention', 'APPLICATION SUBMITTED': 'Application received', 'APPLICATION UNDER REVIEW': 'SASO review started', 'REVISION REQUIRED': 'Your application needs corrections', CONGRATULATIONS: 'Your property has been accredited', 'PAYMENT SETTLED': 'Your payment has been verified', 'PAYMENT RECEIVED': 'Payment received', 'RENEWAL DECISION REQUIRED':'Your renewal decision is needed','RENEWAL DECISION OPENED':'Resident renewal decision opened','WAITING FOR RENEWAL DECISION':'Reservation waiting for renewal decision','RENEWAL DECISION UPDATE':'Renewal decision update','RENEWAL DECISION RECORDED':'Departure intention recorded','RENEWAL EXTENSION REQUESTED':'Renewal extension needs approval','RENEWAL DECISION RESOLVED':'Renewal decision resolved','RENEWAL REVIEW COMPLETE':'Reservation ready for owner review','REPLACEMENT REQUEST UPDATE':'Future request update','REPLACEMENT REQUEST CLOSED':'Future request closed','RENEWAL WAIT ENDED':'Renewal waiting stage ended','REQUEST CLOSED':'Reservation request closed','FUTURE RESERVATION APPROVED':'Future room capacity reserved','REPLACEMENT APPROVAL RECORDED':'Replacement reservation approved','REQUEST EXPIRED AFTER RENEWAL REVIEW':'Reservation request expired' };
    const title = prefix === 'CONGRATULATIONS' && /\bRESTORED\b/i.test(message)
        ? 'Your property has been restored'
        : titles[prefix] || 'Your system notification';
    if (pending && prefix === 'REVISION REQUIRED') note = 'Open Track My Application, verify your registered email, and review the SASO feedback. Correct the requested information or attachments, then resubmit when the system makes that action available.';
    if (!pending && prefix === 'CHECKOUT REMINDER') note = user.role === 'student'
        ? 'Open your notification to review the planned checkout date. If renewal choices are available, record whether you plan to extend or leave. Contact the owner to arrange your departure.'
        : 'Open your notification to review the resident and planned checkout date. Record actual checkout only after the resident leaves.';
    if (!pending && prefix === 'RENEWAL DECISION REQUIRED') note = 'Open your notification and follow the renewal link. Review the available choices and record your decision before the deadline shown in the system.';
    const actionLabel = pending
        ? (approval ? 'Track application & activate account' : prefix === 'REVISION REQUIRED' ? 'Review application corrections' : 'Track my application')
        : 'View notification';
    // Keep the event details intact; avoid repeating its all-caps title in the body.
    const body = titles[prefix] ? message.slice(message.indexOf(':') + 1).trim() : message;
    return {
        subject: `CSPC BH Finder - ${title}`,
        ...emailLayout({ title, name: user.name, message: body, reference, nextStep: note, actionLabel, actionUrl: url.href })
    };
}

export async function sendNotificationViaBrevo(user, message, notificationId) {
    const content = notificationEmailContent(user, message, process.env.FRONTEND_URL);
    const { data } = await axios.post('https://api.brevo.com/v3/smtp/email', {
        sender: { email: process.env.EMAIL_FROM_ADDRESS, name: process.env.EMAIL_FROM_NAME || 'CSPC BH Finder' },
        to: [{ email: user.email }], ...content,
        headers: { 'Idempotency-Key': crypto.createHash('sha256').update(`${process.env.FRONTEND_URL}|${user.email}|${notificationId}`).digest('hex') }
    }, { headers: { 'api-key': process.env.BREVO_API_KEY }, timeout: 15000 });
    if (!data?.messageId) throw new Error('No provider acknowledgement');
    return data.messageId;
}

// Reads only committed notification rows. Email never participates in business transactions.
export function createNotificationEmailWorker({ pool, send = sendNotificationViaBrevo, env = process.env, log = console }) {
    let running = false;
    return async () => {
        if (running || env.NOTIFICATION_EMAIL_ENABLED !== 'true') return;
        if (!env.BREVO_API_KEY || !env.EMAIL_FROM_ADDRESS || !env.FRONTEND_URL) {
            log.warn('[NOTIFICATION EMAIL] Missing configuration; in-app notifications remain available.'); return;
        }
        running = true;
        let connection, locked = false;
        try {
            connection = await pool.getConnection();
            const [locks] = await connection.query("SELECT GET_LOCK('cspc_notification_email', 0) AS acquired");
            locked = Number(locks[0]?.acquired) === 1;
            if (!locked) return;
            // Migration records a cutoff so historical messages are never mass-emailed.
            await connection.query(`INSERT IGNORE INTO notification_email_deliveries (notification_id)
                SELECT n.id FROM notifications n JOIN notification_email_settings s ON s.id = 1
                WHERE n.id > s.start_after_id`);
            const [rows] = await connection.query(`SELECT d.notification_id, d.attempts, n.message, u.email, u.name, u.role, u.status
                FROM notification_email_deliveries d JOIN notifications n ON n.id = d.notification_id
                JOIN users u ON u.id = n.user_id
                WHERE d.status = 'pending' AND d.next_attempt_at <= NOW()
                ORDER BY d.notification_id LIMIT 10`);
            for (const row of rows) {
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email || '') || String(row.email).endsWith('@applicant.invalid')) {
                    await connection.query("UPDATE notification_email_deliveries SET status = 'skipped' WHERE notification_id = ?", [row.notification_id]); continue;
                }
                try {
                    const messageId = await send(row, row.message, row.notification_id);
                    await connection.query("UPDATE notification_email_deliveries SET status = 'accepted', provider_message_id = ?, accepted_at = NOW(), attempts = attempts + 1 WHERE notification_id = ?", [messageId, row.notification_id]);
                } catch (error) {
                    const attempts = Number(row.attempts) + 1;
                    const status = attempts >= 5 ? 'failed' : 'pending';
                    await connection.query('UPDATE notification_email_deliveries SET status = ?, attempts = ?, next_attempt_at = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE notification_id = ?', [status, attempts, Math.min(60, 2 ** attempts), row.notification_id]);
                    // Never log provider error objects, recipients, messages or credentials.
                    log.warn(`[NOTIFICATION EMAIL] Notification ${row.notification_id}: delivery attempt failed.`);
                }
            }
        } catch (error) {
            const missingSchema = error?.code === 'ER_NO_SUCH_TABLE';
            log.warn(missingSchema
                ? '[NOTIFICATION EMAIL] Queue tables are missing. Apply 2026-10-11_add_notification_email_queue.sql before enabling notification emails. In-app workflows are unaffected.'
                : '[NOTIFICATION EMAIL] Worker unavailable. Check migration/configuration; in-app workflows are unaffected.');
        } finally {
            if (locked) await connection.query("SELECT RELEASE_LOCK('cspc_notification_email')").catch(() => {});
            connection?.release(); running = false;
        }
    };
}
