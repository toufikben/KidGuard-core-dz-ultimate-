import assert from 'node:assert/strict';
import { SmsService } from '../src/services/SmsService';
import { EmailService } from '../src/services/EmailService';

/**
 * SMS/email handoff must never claim a delivery, and must never claim the
 * composer opened when no handler could be confirmed. The era of
 * "أُرسلت بنجاح" alerts is what these assertions lock down.
 */

const sms = SmsService.getInstance();
const email = EmailService.getInstance();

const loc = {
  latitude: 36.7538,
  longitude: 3.0588,
  accuracy: 12,
  speed: null,
  heading: null,
  altitude: null,
  timestamp: 1_800_000_000_000,
};

// 1. Empty / malformed numbers are rejected before any handoff attempt.
const empty = await sms.sendAlertSms('', 'Child', 'test', loc, 'CONFIRM');
assert.equal(empty.success, false, 'empty phone must not report success');
assert.equal(empty.handedOff, false);
assert.equal(empty.delivered, false);
assert.ok(empty.error, 'empty phone must explain the rejection');

const bad = await sms.sendAlertSms('12', 'Child', 'test', loc, 'CONFIRM');
assert.equal(bad.success, false, 'malformed phone must not report success');
assert.equal(bad.handedOff, false);

// 2. A well-formed number still cannot succeed without a composer. In the node
//    test runtime there is no DOM and no native bridge, so the honest answer is
//    failure — the old code returned success unconditionally here.
const unreachable = await sms.sendAlertSms('+213555000000', 'Child', 'test', loc, 'CONFIRM');
assert.equal(unreachable.success, false, 'no composer must not report success');
assert.equal(unreachable.handedOff, false);
assert.equal(unreachable.delivered, false, 'delivery can never be observed locally');
assert.ok(unreachable.error);

// 3. Email: blank recipient is a hard no, never a silent success.
assert.equal(await email.sendEmail('', 'subject', 'body'), false);
assert.equal(await email.sendEmail('   ', 'subject', 'body'), false);

// 4. A real recipient without any mail client also fails honestly.
assert.equal(await email.sendEmail('parent@example.com', 'subject', 'body'), false);

// 5. The dispatch result never exposes a delivery confirmation field set true.
const alert = await email.sendAlert('parent@example.com', 'Child', 'out of zone', loc, 'MAILTO');
assert.equal(alert.delivered, false);
assert.equal(alert.success, false);
assert.equal(alert.handedOff, false);
assert.ok(alert.error);

console.log('SMS/email handoff honesty tests passed');
