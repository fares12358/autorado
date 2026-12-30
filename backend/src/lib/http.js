export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}
export const bad = (code, message) => new HttpError(400, code, message);
export const unauthorized = (code = 'unauthorized') => new HttpError(401, code);
export const forbidden = (code = 'forbidden') => new HttpError(403, code);
export const notFound = (code = 'not_found') => new HttpError(404, code);
export const conflict = (code) => new HttpError(409, code);

// Small input checks. Return the cleaned value or throw 400.
export function str(v, name, { min = 1, max = 200 } = {}) {
  if (typeof v !== 'string') throw bad('invalid_' + name);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad('invalid_' + name);
  return s;
}
export function email(v) {
  const s = str(v, 'email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('invalid_email');
  return s;
}
export function password(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw bad('invalid_password', 'Password must be 8 to 200 characters');
  return v;
}
export function code6(v) {
  const s = str(v, 'code', { min: 6, max: 6 });
  if (!/^\d{6}$/.test(s)) throw bad('invalid_code');
  return s;
}
