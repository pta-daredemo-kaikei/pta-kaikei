/* crypto.js — 帳簿パスワード(PBKDF2 SHA-256 → AES-GCM 256)。ブラウザ/Node 共用。
   新規保存は 600,000 回。読込時はファイルに記録された反復回数(旧 310,000 回など)を使う。 */
var PtaCrypto = (function () {
  'use strict';
  const ITER = 600000;
  const LEGACY_ITER = 310000;
  const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;

  function b64(bytes) {
    let s = '';
    const u = new Uint8Array(bytes);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(str);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function randomBytes(n) {
    const u = new Uint8Array(n);
    globalThis.crypto.getRandomValues(u);
    return u;
  }
  async function deriveKey(password, salt, iter) {
    iter = Number(iter) || ITER;
    const enc = new TextEncoder();
    const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
  }
  // 導出済みの鍵で暗号化(自動保存の高速化用)。iter は鍵導出に使った回数(メタ情報として記録)
  async function encryptWithKey(key, salt, obj, iter) {
    const iv = randomBytes(12);
    const data = new TextEncoder().encode(JSON.stringify(obj));
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, data);
    return {
      schemaVersion: 1, encrypted: true,
      kdf: { name: 'PBKDF2', iter: Number(iter) || ITER, hash: 'SHA-256', salt: b64(salt) },
      iv: b64(iv), data: b64(ct)
    };
  }
  async function encrypt(obj, password, opts) {
    const iter = (opts && opts.iter) || ITER;
    const salt = randomBytes(16);
    const key = await deriveKey(password, salt, iter);
    return encryptWithKey(key, salt, obj, iter);
  }
  async function decrypt(fileObj, password) {
    if (!fileObj || !fileObj.encrypted) throw new Error('暗号化ファイルではありません');
    if (!fileObj.kdf || fileObj.kdf.name !== 'PBKDF2' || !fileObj.kdf.salt) throw new Error('暗号化ファイルの形式が不明です');
    const iter = Number(fileObj.kdf.iter) || LEGACY_ITER;
    if (iter < 1000 || iter > 10000000) throw new Error('暗号化ファイルの反復回数が不正です');
    const salt = unb64(fileObj.kdf.salt);
    const key = await deriveKey(password, salt, iter);
    const obj = await decryptWithKey(key, fileObj);
    return { obj, key, salt, iter };
  }
  async function decryptWithKey(key, fileObj) {
    const iv = unb64(fileObj.iv);
    const ct = unb64(fileObj.data);
    let pt;
    try {
      pt = await subtle().decrypt({ name: 'AES-GCM', iv }, key, ct);
    } catch (e) {
      throw new Error('パスワードが違います(または帳簿ファイルが壊れています)');
    }
    return JSON.parse(new TextDecoder().decode(pt));
  }
  function isEncrypted(obj) { return !!(obj && obj.encrypted === true && obj.data); }
  function available() { return !!subtle(); }

  return { ITER, LEGACY_ITER, deriveKey, encrypt, encryptWithKey, decrypt, decryptWithKey, isEncrypted, available, randomBytes, b64, unb64 };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PtaCrypto;
