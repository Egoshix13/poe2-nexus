import React, { useEffect, useRef, useState } from 'react';
import type { Locale } from '@poe2-nexus/shared';
import { Keyboard, RotateCcw } from 'lucide-react';

interface HotkeyRecorderInputProps {
  label: string;
  value: string;
  defaultValue: string;
  conflict?: boolean;
  locale: Locale;
  onChange: (nextCombo: string) => void;
}

const FORBIDDEN_COMBOS = new Set([
  'ctrl+c',
  'ctrl+alt+c',
  'ctrl+v',
  'ctrl+x',
  'ctrl+z',
  'ctrl+a',
  'ctrl+alt+delete',
  'alt+f4',
  'alt+tab',
  'alt+escape',
  'ctrl+k',
]);

export function normalizeHotkeyKey(combo: string): string {
  const parts = combo
    .trim()
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length < 2) return combo.trim().toLowerCase();
  const mods: string[] = [];
  const main = parts[parts.length - 1];
  const modSet = new Set(parts.slice(0, -1));
  if (modSet.has('ctrl') || modSet.has('control')) mods.push('ctrl');
  if (modSet.has('alt')) mods.push('alt');
  if (modSet.has('shift')) mods.push('shift');
  if (modSet.has('super') || modSet.has('meta') || modSet.has('cmd') || modSet.has('command')) {
    mods.push('super');
  }
  return [...mods, main].join('+');
}

function formatKeyFromEvent(e: KeyboardEvent): string | null {
  const { code, key } = e;
  if (
    key === 'Control' ||
    key === 'Shift' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'AltGraph'
  ) {
    return null;
  }
  // Prefer layout-mapped ASCII letters (e.g. AZERTY A/Z/Q/W/M match Windows VK_A..VK_Z)
  // before falling back to physical ANSI e.code for digits and non-Latin keyboard layouts.
  if (key.length === 1 && /^[a-zA-Z]$/.test(key)) return key.toUpperCase();
  if (/^Key([A-Z])$/.test(code)) return code.slice(3);
  if (/^Digit([0-9])$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code === 'Space' || key === ' ') return 'Space';
  if (code === 'Backquote') return 'Backquote';
  if (code === 'Tab') return 'Tab';
  if (code === 'Insert') return 'Insert';
  if (code === 'Delete') return 'Delete';
  if (code === 'Home') return 'Home';
  if (code === 'End') return 'End';
  if (code === 'PageUp') return 'PageUp';
  if (code === 'PageDown') return 'PageDown';
  if (key.length === 1 && /[0-9]/.test(key)) return key;
  return null;
}

export const HotkeyRecorderInput: React.FC<HotkeyRecorderInputProps> = ({
  label,
  value,
  defaultValue,
  conflict = false,
  locale,
  onChange,
}) => {
  const isFr = locale === 'fr';
  const [recording, setRecording] = useState(false);
  const [hintError, setHintError] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (e.key === 'Escape') {
        setRecording(false);
        setHintError(null);
        return;
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        onChange('');
        setRecording(false);
        setHintError(null);
        return;
      }

      const mainKey = formatKeyFromEvent(e);
      if (!mainKey) return; // Still holding only modifier keys

      const mods: string[] = [];
      if (e.ctrlKey) mods.push('Ctrl');
      if (e.altKey) mods.push('Alt');
      if (e.shiftKey) mods.push('Shift');

      if (mods.length === 0) {
        setHintError(
          isFr
            ? 'Ajoute Alt, Ctrl ou Shift + une touche.'
            : 'Requires Alt, Ctrl, or Shift + a key.'
        );
        return;
      }

      const combo = [...mods, mainKey].join('+');
      if (FORBIDDEN_COMBOS.has(normalizeHotkeyKey(combo))) {
        setHintError(
          isFr
            ? `${combo} est réservé (copier/coller/système).`
            : `${combo} is reserved (clipboard/system shortcut).`
        );
        return;
      }

      setHintError(null);
      setRecording(false);
      onChange(combo);
    };

    const onBlur = () => {
      setRecording(false);
    };

    const onOutsidePointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (btnRef.current && target && btnRef.current.contains(target)) return;
      setRecording(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    window.addEventListener('mousedown', onOutsidePointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
      window.removeEventListener('mousedown', onOutsidePointerDown, true);
    };
  }, [recording, isFr, onChange]);

  const isModifiedFromDefault =
    normalizeHotkeyKey(value) !== normalizeHotkeyKey(defaultValue);

  return (
    <div className="flex h-full flex-col justify-between space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className="text-body leading-tight text-ink-3">{label}</span>
        {isModifiedFromDefault && (
          <button
            type="button"
            onClick={() => {
              setRecording(false);
              setHintError(null);
              onChange(defaultValue);
            }}
            title={
              isFr
                ? `Réinitialiser (${defaultValue})`
                : `Reset to default (${defaultValue})`
            }
            aria-label={isFr ? 'Réinitialiser le raccourci' : 'Reset hotkey'}
            className="rounded p-0.5 text-ink-3 hover:text-accent-hi"
          >
            <RotateCcw className="h-2.5 w-2.5" />
          </button>
        )}
      </div>

      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          setHintError(null);
          setRecording((r) => !r);
        }}
        onBlur={() => setRecording(false)}
        className={`flex h-8 w-full items-center justify-between gap-1.5 rounded-md border px-2.5 font-mono-num text-body transition-colors ${
          recording
            ? 'border-accent bg-accent/16 text-accent-hi ring-1 ring-accent/45'
            : conflict || hintError
              ? 'border-loss/60 bg-loss/10 text-loss-hi'
              : 'border-line-strong bg-inset text-ink hover:border-accent/45'
        }`}
      >
        <span className="truncate">
          {recording
            ? isFr
              ? 'Appuie sur les touches…'
              : 'Press shortcut…'
            : value || (isFr ? 'Désactivé' : 'Disabled')}
        </span>
        <Keyboard
          className={`h-3 w-3 shrink-0 ${
            recording ? 'animate-pulse text-accent-hi' : 'text-ink-3'
          }`}
        />
      </button>

      {hintError ? (
        <span className="text-small text-loss-hi">{hintError}</span>
      ) : conflict ? (
        <span className="text-small text-loss-hi">
          {isFr ? 'Conflit avec un autre raccourci' : 'Duplicate hotkey conflict'}
        </span>
      ) : recording ? (
        <span className="text-small text-ink-3">
          {isFr ? 'ESC annuler · Retour désactiver' : 'ESC cancel · Backspace disable'}
        </span>
      ) : null}
    </div>
  );
};
