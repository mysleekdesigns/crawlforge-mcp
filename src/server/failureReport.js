/**
 * failureReport - what a failed call sends to the usage log: an error code, the
 * message the caller was sent, and the target's HTTP status, under the keys the
 * website's request log reads (`error_code`, `error_message`, `target_status`,
 * `blocked_vendor`, `next_step`).
 *
 * This text leaves the machine, and it can quote what the caller passed in, so
 * the message is masked: the call's own secrets and typed text, anything shaped
 * like a key, credentials in URLs, and local file paths. A call that asked for
 * redact_pii sends no message at all: redaction does not cover every error text.
 */

import { cleanErrorText } from './errorText.js';
import { classifyError, errorStrings } from './fallbackHints.js';
import { preflightRefusal } from './requestContext.js';
import { auditUrl } from '../utils/complianceAudit.js';
import { maskMessage } from '../utils/secretMask.js';

/** The website's own cap for a REST failure message. */
const MAX_MESSAGE_CHARS = 500;

/** classifyError's classes, as the codes the website already explains. */
const CODE_BY_CLASS = {
  ssrf: 'SSRF_BLOCKED',
  blocked: 'BLOCKED',
  robots: 'ROBOTS_DISALLOWED',
  host_blocked: 'HOST_BLOCKED',
  not_found: 'TARGET_HTTP_ERROR',
  refused: 'FETCH_FAILED',
  validation: 'VALIDATION_ERROR',
  timeout: 'FETCH_TIMEOUT',
  selector: 'SELECTOR_NOT_FOUND'
};

/**
 * @param {object|null} parsed - the failed result's JSON body, or null for plain text
 * @param {string} text - the failed result's text, or a thrown error's message
 * @param {object} params - the call's params, whose secrets the message must not repeat
 * @param {string} [nextStep] - the next step the caller was sent
 * @returns {{ error_code?: string, error_message?: string, target_status?: number, blocked_vendor?: string, next_step?: string }}
 */
export function describeFailure(parsed, text, params, nextStep) {
  const vendor = typeof parsed?.blocked?.vendor === 'string' ? parsed.blocked.vendor : '';
  const masked = (value) => auditUrl(maskMessage(value, params)).slice(0, MAX_MESSAGE_CHARS);
  const code = [parsed?.code, parsed?.error_code, parsed?.error?.code].find((c) => typeof c === 'string' && c)
    ?? preflightRefusal()
    ?? (vendor ? 'BLOCKED' : undefined)
    ?? CODE_BY_CLASS[classifyError(parsed, text)?.cls];
  const message = params?.redact_pii ? '' : masked(cleanErrorText([...new Set(errorStrings(parsed, text))].join(' | ')));
  const status = parsed?.status ?? parsed?.statusCode;
  return {
    ...(code ? { error_code: code.slice(0, 64) } : {}),
    ...(message ? { error_message: message } : {}),
    ...(Number.isInteger(status) && status >= 400 ? { target_status: status } : {}),
    ...(vendor ? { blocked_vendor: vendor.slice(0, 64) } : {}),
    ...(nextStep && !params?.redact_pii ? { next_step: masked(nextStep) } : {})
  };
}
