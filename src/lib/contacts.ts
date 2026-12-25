import type { MailAddress, MailSummary } from '../types/mail';

export interface SavedContact {
  email: string;
  name: string;
  note?: string;
  count: number;
  lastSeenIso: string;
  source: 'auto' | 'manual';
}

const CONTACTS_STORAGE_PREFIX = 'legacymailbox.contacts.v1.';
const MAX_CONTACTS = 400;
const EMAIL_VALID_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function loadContacts(accountKey: string): SavedContact[] {
  try {
    const raw = localStorage.getItem(`${CONTACTS_STORAGE_PREFIX}${accountKey.toLowerCase()}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is SavedContact => Boolean(c && typeof c.email === 'string' && EMAIL_VALID_RE.test(c.email)))
      .slice(0, MAX_CONTACTS);
  } catch {
    return [];
  }
}

export function saveContacts(accountKey: string, contacts: SavedContact[]): void {
  try {
    localStorage.setItem(
      `${CONTACTS_STORAGE_PREFIX}${accountKey.toLowerCase()}`,
      JSON.stringify(contacts.slice(0, MAX_CONTACTS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function sortContacts(list: SavedContact[]): SavedContact[] {
  return [...list].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return new Date(b.lastSeenIso).getTime() - new Date(a.lastSeenIso).getTime();
  });
}

export function mergeContactsFromAddresses(
  existing: SavedContact[],
  addresses: MailAddress[],
  selfEmail: string,
  boostWeight = 1
): SavedContact[] {
  const map = new Map<string, SavedContact>();
  for (const item of existing) {
    map.set(item.email.toLowerCase(), { ...item });
  }

  const normalizedSelf = selfEmail.trim().toLowerCase();
  const nowIso = new Date().toISOString();

  for (const addr of addresses) {
    const email = (addr.address || '').trim();
    if (!email || !EMAIL_VALID_RE.test(email)) continue;
    const key = email.toLowerCase();
    if (key === normalizedSelf) continue;

    const cleanName = (addr.name || '').trim();
    const prev = map.get(key);
    if (prev) {
      map.set(key, {
        ...prev,
        name: prev.source === 'manual' && prev.name ? prev.name : cleanName || prev.name,
        count: prev.count + boostWeight,
        lastSeenIso: nowIso,
      });
    } else {
      map.set(key, {
        email,
        name: cleanName,
        count: boostWeight,
        lastSeenIso: nowIso,
        source: 'auto',
      });
    }
  }

  return sortContacts(Array.from(map.values())).slice(0, MAX_CONTACTS);
}

export function mergeContactsFromInbox(
  existing: SavedContact[],
  messages: MailSummary[],
  selfEmail: string
): SavedContact[] {
  const collected: MailAddress[] = [];
  for (const msg of messages) {
    if (msg.from?.address) collected.push(msg.from);
    if (Array.isArray(msg.to)) collected.push(...msg.to);
    if (Array.isArray(msg.cc)) collected.push(...msg.cc);
  }
  return mergeContactsFromAddresses(existing, collected, selfEmail, 1);
}

export function upsertManualContact(
  existing: SavedContact[],
  email: string,
  name: string,
  note?: string
): SavedContact[] {
  const cleanEmail = email.trim();
  if (!EMAIL_VALID_RE.test(cleanEmail)) return existing;
  const key = cleanEmail.toLowerCase();
  const map = new Map(existing.map((c) => [c.email.toLowerCase(), c]));
  const prev = map.get(key);
  map.set(key, {
    email: cleanEmail,
    name: name.trim(),
    note: note?.trim() || undefined,
    count: Math.max(prev?.count ?? 1, 2),
    lastSeenIso: new Date().toISOString(),
    source: 'manual',
  });
  return sortContacts(Array.from(map.values())).slice(0, MAX_CONTACTS);
}

export function removeContact(existing: SavedContact[], email: string): SavedContact[] {
  const key = email.trim().toLowerCase();
  return existing.filter((c) => c.email.toLowerCase() !== key);
}
