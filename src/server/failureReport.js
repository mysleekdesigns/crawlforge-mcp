/**
 * failureReport - what a failed call sends to the usage log: an error code, the
 * message the caller was sent, and the target's HTTP status, under the keys the
 * website's request log reads (`error_code`, `error_message`, `target_status`).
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
 * @returns {{ error_code?: string, error_message?: string, target_status?: number }}
 */
export function describeFailure(parsed, text, params) {
  const code = [parsed?.code, parsed?.error_code, parsed?.error?.code].find((c) => typeof c === 'string' && c)
    ?? preflightRefusal()
    ?? CODE_BY_CLASS[classifyError(parsed, text)?.cls];
  const message = params?.redact_pii ? '' : maskMessage(cleanErrorText([...new Set(errorStrings(parsed, text))].join(' | ')), params)
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => auditUrl(url))
    .slice(0, MAX_MESSAGE_CHARS);
  const status = parsed?.status ?? parsed?.statusCode;
  return {
    ...(code ? { error_code: code.slice(0, 64) } : {}),
    ...(message ? { error_message: message } : {}),
    ...(Number.isInteger(status) && status >= 400 ? { target_status: status } : {})
  };
}
