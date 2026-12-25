import React, { useMemo, useState } from 'react';
import {
  Menu,
  PenSquare,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { SavedContact } from '../lib/contacts';
import { getAvatarTone, getInitials } from '../lib/format';
import { useI18n } from '../lib/i18n';

interface ContactsPaneProps {
  contacts: SavedContact[];
  onOpenMobileMenu: () => void;
  onComposeTo: (email: string) => void;
  onAddContact: (email: string, name: string, note?: string) => void;
  onDeleteContact: (email: string) => void;
}

export function ContactsPane({
  contacts,
  onOpenMobileMenu,
  onComposeTo,
  onAddContact,
  onDeleteContact,
}: ContactsPaneProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.email.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.note && c.note.toLowerCase().includes(q))
    );
  }, [contacts, query]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedEmail = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError(t.errInvalidEmail);
      return;
    }
    onAddContact(trimmedEmail, newName.trim(), newNote.trim() || undefined);
    setNewName('');
    setNewEmail('');
    setNewNote('');
    setShowAddForm(false);
  };

  return (
    <main className="flex-1 flex flex-col h-full bg-white min-w-0">
      {/* Header */}
      <div className="h-14 px-5 border-b border-[#E5E7EB] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label={t.openFolderMenu}
            className="lg:hidden p-1.5 -ml-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1
            style={{ fontSize: 'var(--fs-list-header)' }}
            className="font-display font-bold text-[#0F172A] whitespace-nowrap"
          >
            {t.contactsTitle}
          </h1>
          <span className="text-xs tabular-nums text-[#64748B]">{contacts.length}</span>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddForm((v) => !v);
            setFormError(null);
          }}
          className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t.addContact}</span>
        </button>
      </div>

      {/* Search & Optional Add Form */}
      <div className="px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F8F9FB]/60 space-y-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 max-w-4xl">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchContactsPlaceholder}
              className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#475569] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <p className="text-xs text-[#64748B]">{t.contactsAutoHint}</p>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAdd}
            className="max-w-3xl p-4 rounded-xl bg-white border border-[#E5E7EB] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-[#475569] mb-1">{t.emailRequiredLabel}</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="partner@example.com"
                  className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#475569] mb-1">{t.displayNameLabel}</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.displayNamePlaceholder}
                  className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#475569] mb-1">{t.noteOptionalLabel}</label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={t.notePlaceholder}
                  className="w-full h-9 px-3 rounded-lg border border-[#E5E7EB] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>
            {formError && <p className="text-xs text-[#DC2626]">{formError}</p>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-8 px-3 rounded-lg border border-[#E5E7EB] text-xs font-medium text-[#475569] hover:bg-[#F8F9FB] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="h-8 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
              >
                {t.saveContact}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Contacts List */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <Users className="w-9 h-9 text-[#CBD5E1] mb-3" />
            <p className="text-sm font-medium text-[#334155]">
              {query ? t.noMatchingContacts : t.noContactsYet}
            </p>
            <p className="text-xs text-[#64748B] mt-1 max-w-xs leading-relaxed">
              {query ? t.tryOtherKeyword : t.contactsEmptyHint}
            </p>
          </div>
        ) : (
          <div className="max-w-4xl divide-y divide-[#E5E7EB] border-t border-b border-[#E5E7EB]">
            {filtered.map((contact) => {
              const addrObj = { name: contact.name, address: contact.email };
              return (
                <div
                  key={contact.email}
                  className="py-3 flex items-center justify-between gap-4 hover:bg-[#F8F9FB] px-2 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center font-display font-semibold text-xs shrink-0 ${getAvatarTone(
                        contact.email
                      )}`}
                    >
                      {getInitials(addrObj)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          style={{ fontSize: 'var(--fs-list-subject)' }}
                          className="font-semibold text-[#0F172A] truncate"
                        >
                          {contact.name || contact.email.split('@')[0]}
                        </span>
                        {contact.note && (
                          <span className="text-xs text-[#64748B] truncate">· {contact.note}</span>
                        )}
                      </div>
                      <div className="text-xs text-[#64748B] truncate flex items-center gap-2">
                        <span className="truncate">{contact.email}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums shrink-0">
                          {contact.source === 'manual' ? t.savedManualTag : t.contactFreq(contact.count)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onComposeTo(contact.email)}
                      className="h-8 px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#EFF4FF] hover:text-[#1D4ED8] hover:border-[#BFDBFE] text-xs font-medium text-[#334155] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <PenSquare className="w-3.5 h-3.5" />
                      <span>{t.writeTo}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(contact.email)}
                      title={t.removeContactTitle}
                      aria-label={`${t.removeContactTitle} ${contact.email}`}
                      className="p-2 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
