// Makes VIP unlock codes for the game: SLPL-XXXX-XXXX-CCCC, where the last block is a checksum the game checks.
// usage: node tools/vip_codes.js [count]      (default 1)
// VIP_SALT and the alphabet must match the ones in src/game.html, or the game will reject the codes.
const crypto = require('crypto');
const VIP_SALT = 'tussock-schist-2026', VIP_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function vipHash(str) { // cyrb53, the same as the game's
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
function makeCode() {
  const bytes = crypto.randomBytes(8);
  const body = [...bytes].map(b => VIP_ABC[b % 32]).join('');
  let h = vipHash(VIP_SALT + body), sum = '';
  for (let i = 0; i < 4; i++) { sum += VIP_ABC[h % 32]; h = Math.floor(h / 32); }
  return `SLPL-${body.slice(0, 4)}-${body.slice(4)}-${sum}`;
}

const n = Math.max(1, Math.min(1000, parseInt(process.argv[2] || '1', 10) || 1));
for (let i = 0; i < n; i++) console.log(makeCode());
