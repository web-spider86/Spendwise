const PIN_STORAGE_KEY = 'spendwise_pin_hash';

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`spendwise-pin-salt:${pin}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback if crypto.subtle unavailable
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function hasPinLock(): boolean {
  return Boolean(localStorage.getItem(PIN_STORAGE_KEY));
}

export async function setPinLock(pin: string): Promise<void> {
  const hashed = await hashPin(pin);
  localStorage.setItem(PIN_STORAGE_KEY, hashed);
}

export function clearPinLock(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
}

export async function verifyPinLock(pin: string): Promise<boolean> {
  const stored = localStorage.getItem(PIN_STORAGE_KEY);
  if (!stored) return true;
  const hashed = await hashPin(pin);
  return hashed === stored;
}
