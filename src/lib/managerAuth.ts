import { Shop } from '../types/optical';

const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hash(password: string, saltHex: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Criptografia do navegador indisponível neste ambiente.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

export function hasConfiguredManagerCredentials(shop: Shop): boolean {
  return Boolean(
    shop.managerLogin &&
      shop.managerLogin.trim().length >= 3 &&
      shop.managerPassSalt &&
      shop.managerPassHash
  );
}

export async function createManagerCredentials(
  login: string,
  password: string
): Promise<{
  managerLogin: string;
  managerPassSalt: string;
  managerPassHash: string;
}> {
  const cleanLogin = login.trim().slice(0, 60);
  if (cleanLogin.length < 3) {
    throw new Error('Informe um login com pelo menos 3 caracteres.');
  }
  if (password.length < 6) {
    throw new Error('A senha do gerente/dono deve ter pelo menos 6 caracteres.');
  }
  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await derivePbkdf2Hash(password, saltHex);
  return {
    managerLogin: cleanLogin,
    managerPassSalt: saltHex,
    managerPassHash: hashHex,
  };
}

export async function verifyManagerCredentials(
  shop: Shop,
  login: string,
  password: string
): Promise<boolean> {
  if (!hasConfiguredManagerCredentials(shop)) return false;
  const expectedLogin = (shop.managerLogin || '').trim().toLowerCase();
  const givenLogin = login.trim().toLowerCase();
  if (!expectedLogin || givenLogin !== expectedLogin) return false;
  const computed = await derivePbkdf2Hash(password, shop.managerPassSalt || '');
  return constantTimeEqual(computed, shop.managerPassHash || '');
}
