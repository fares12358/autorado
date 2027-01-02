// Collections the app uses, with the unique indexes and TTL indexes both stores must honour.
export const UNIQUES = {
  users: [['email']],
  admins: [['email']],
  roles: [['name']],
  stores: [['key']],
  credentials: [['userId']],
  refreshTokens: [['hash']],
  otps: [['email', 'purpose']],
  settings: [['key']],
  userSettings: [['userId']],
  alerts: [['userId']],
  botState: [['userId']],
  chatImages: [['userId', 'key']],
  itemData: [['userId']], // items and top-ups auto pricing: settings, last list, decisions, log (one document per account)
  importData: [['userId']], // item importer: queue, daily count, log (one document per account)
  pendingChats: [['userId', 'requestId']], // boost chats waiting for the buyer to open the chat (one row each, dropped after 1 hour)
  offerClaims: [['userId', 'requestId']], // claim before send: one offer and one chat message per request, ever
};
export const TTL = { otps: 'expiresAt', refreshTokens: 'expiresAt' };

export class DuplicateKeyError extends Error {
  constructor(coll) {
    super('Duplicate key in ' + coll);
    this.code = 'duplicate';
    this.coll = coll;
  }
}
