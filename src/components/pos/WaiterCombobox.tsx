'use client';

import React, { useState, useRef, useEffect, useMemo, useImperativeHandle, forwardRef } from 'react';
import { UserCheck, Check, X, ChevronDown, UserPlus } from 'lucide-react';

export interface WaiterComboboxHandle {
  focus: () => void;
  open: () => void;
  close: () => void;
}

interface WaiterComboboxProps {
  value: string;
  onChange: (value: string) => void;
  waiters: string[];
  placeholder?: string;
  onCommit?: (selectedName: string) => void;
  className?: string;
  compact?: boolean;
  showShortcutBadge?: boolean;
}

export const WaiterCombobox = forwardRef<WaiterComboboxHandle, WaiterComboboxProps>(
  (
    {
      value,
      onChange,
      waiters = [],
      placeholder = 'Staff / Waiter',
      onCommit,
      className = '',
      compact = false,
      showShortcutBadge = true,
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [inputValue, setInputValue] = useState(value || '');
    const [highlightedIndex, setHighlightedIndex] = useState(0);

    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLUListElement>(null);

    // Sync input value with external value
    useEffect(() => {
      setInputValue(value || '');
    }, [value]);

    // Expose focus and open methods via ref
    useImperativeHandle(ref, () => ({
      focus: () => {
        setIsOpen(true);
        setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 30);
      },
      open: () => {
        setIsOpen(true);
        setHighlightedIndex(0);
      },
      close: () => {
        setIsOpen(false);
      },
    }));

    // Filter options based on input value
    const filteredWaiters = useMemo(() => {
      const q = inputValue.trim().toLowerCase();
      // If input matches currently selected value or is empty, show all available waiters
      if (!q || (value && q === value.trim().toLowerCase())) return waiters;
      return waiters.filter((w) => w.toLowerCase().includes(q));
    }, [waiters, inputValue, value]);

    // Check if input value exactly matches any configured waiter
    const exactMatch = useMemo(() => {
      const q = inputValue.trim().toLowerCase();
      return waiters.some((w) => w.toLowerCase() === q);
    }, [waiters, inputValue]);

    const showCustomOption = Boolean(inputValue.trim() && !exactMatch && (!value || inputValue.trim().toLowerCase() !== value.trim().toLowerCase()));

    // Total items in dropdown
    const totalOptionsCount = filteredWaiters.length + (showCustomOption ? 1 : 0);

    // Reset highlight index when filtered list changes
    useEffect(() => {
      setHighlightedIndex(0);
    }, [filteredWaiters.length, showCustomOption]);

    // Close on click outside
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
          setIsOpen(false);
          // If typed text didn't get selected, keep what was typed or revert
          if (inputValue !== value) {
            onChange(inputValue.trim());
          }
        }
      };

      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [inputValue, value, onChange]);

    // Scroll highlighted item into view
    useEffect(() => {
      if (isOpen && listRef.current) {
        const activeItem = listRef.current.children[highlightedIndex] as HTMLElement;
        if (activeItem) {
          activeItem.scrollIntoView({ block: 'nearest' });
        }
      }
    }, [highlightedIndex, isOpen]);

    const handleSelect = (name: string) => {
      const cleanName = name.trim();
      setInputValue(cleanName);
      onChange(cleanName);
      setIsOpen(false);
      onCommit?.(cleanName);
    };

    const handleClear = (e?: React.MouseEvent) => {
      e?.stopPropagation();
      setInputValue('');
      onChange('');
      inputRef.current?.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      // If dropdown is closed, Down arrow opens it
      if (!isOpen) {
        if (e.key === 'ArrowDown' || e.key === 'Enter') {
          e.preventDefault();
          setIsOpen(true);
          setHighlightedIndex(0);
          return;
        }
      }

      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          if (totalOptionsCount > 0) {
            setHighlightedIndex((prev) => (prev + 1) % totalOptionsCount);
          }
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          if (totalOptionsCount > 0) {
            setHighlightedIndex((prev) => (prev - 1 + totalOptionsCount) % totalOptionsCount);
          }
          break;
        }
        case 'Enter': {
          e.preventDefault();
          if (totalOptionsCount > 0) {
            if (showCustomOption && highlightedIndex === filteredWaiters.length) {
              handleSelect(inputValue);
            } else if (filteredWaiters[highlightedIndex]) {
              handleSelect(filteredWaiters[highlightedIndex]);
            } else if (inputValue.trim()) {
              handleSelect(inputValue);
            }
          } else if (inputValue.trim()) {
            handleSelect(inputValue);
          } else {
            setIsOpen(false);
            onCommit?.(value);
          }
          break;
        }
        case 'Escape': {
          e.preventDefault();
          setIsOpen(false);
          setInputValue(value || '');
          onCommit?.(value);
          break;
        }
        case 'Tab': {
          // Commit current selection and allow default tab behavior
          if (isOpen && totalOptionsCount > 0) {
            if (showCustomOption && highlightedIndex === filteredWaiters.length) {
              handleSelect(inputValue);
            } else if (filteredWaiters[highlightedIndex]) {
              handleSelect(filteredWaiters[highlightedIndex]);
            }
          }
          setIsOpen(false);
          break;
        }
      }
    };

    return (
      <div ref={containerRef} className={`relative inline-block ${className}`}>
        {/* Main Input Container */}
        <div
          className={`flex items-center bg-card border border-border rounded-xl transition-all shadow-2xs gap-1.5 ${
            compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
          } ${
            isOpen
              ? 'ring-2 ring-primary/20 border-primary'
              : 'hover:border-slate-400 dark:hover:border-slate-600 focus-within:ring-1 focus-within:ring-primary focus-within:border-primary'
          }`}
          onClick={() => {
            setIsOpen(true);
            inputRef.current?.focus();
            inputRef.current?.select();
          }}
        >
          <UserCheck
            className={`shrink-0 ${
              value
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-muted-foreground'
            } ${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`}
          />

          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            placeholder={placeholder}
            onFocus={() => {
              setIsOpen(true);
              inputRef.current?.select();
            }}
            onChange={(e) => {
              setInputValue(e.target.value);
              setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            className={`bg-transparent text-foreground placeholder:text-muted-foreground outline-hidden font-medium ${
              compact ? 'w-20 sm:w-28 text-[11px]' : 'w-24 sm:w-36 text-xs'
            }`}
            title="Assign Waiter / Server (Alt+W)"
            autoComplete="off"
            spellCheck={false}
          />

          {/* Quick Clear Button */}
          {inputValue && (
            <button
              type="button"
              onClick={handleClear}
              className="text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer transition-colors"
              title="Clear waiter"
            >
              <X className="w-3 h-3" />
            </button>
          )}

          {/* Shortcut hint badge or dropdown toggle */}
          {showShortcutBadge && !inputValue && (
            <kbd className="hidden sm:inline-block px-1 py-0.2 bg-muted/60 text-muted-foreground text-[9px] font-mono rounded border border-border/60">
              Alt+W
            </kbd>
          )}

          <ChevronDown
            className={`w-3 h-3 text-muted-foreground transition-transform shrink-0 ${
              isOpen ? 'rotate-180 text-foreground' : ''
            }`}
          />
        </div>

        {/* Dropdown Menu */}
        {isOpen && (
          <div className="absolute left-0 mt-1.5 w-56 sm:w-64 bg-card border border-border rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in-50 zoom-in-95 duration-100">
            {/* Header / Keyboard Hint */}
            <div className="px-3 py-1.5 bg-muted/40 border-b border-border/60 flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="font-semibold uppercase tracking-wider">Select Waiter</span>
              <span className="font-mono flex items-center gap-1">
                <kbd className="px-1 bg-background rounded border border-border">↑</kbd>
                <kbd className="px-1 bg-background rounded border border-border">↓</kbd>
                <kbd className="px-1 bg-background rounded border border-border">↵</kbd>
              </span>
            </div>

            <ul ref={listRef} className="max-h-56 overflow-y-auto p-1 text-xs divide-y divide-border/20">
              {/* Option to clear/unassign if waiter is selected */}
              {value && (
                <li
                  onClick={() => handleSelect('')}
                  className="px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-between cursor-pointer transition-colors text-[11px]"
                >
                  <span className="flex items-center gap-2">
                    <X className="w-3.5 h-3.5 text-red-500" />
                    <span>Unassign / No Waiter</span>
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">Clear</span>
                </li>
              )}

              {/* Configured Waiters */}
              {filteredWaiters.map((waiter, idx) => {
                const isSelected = value?.trim().toLowerCase() === waiter.toLowerCase();
                const isHighlighted = idx === highlightedIndex;

                return (
                  <li
                    key={waiter}
                    onClick={() => handleSelect(waiter)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`px-2.5 py-1.5 rounded-lg flex items-center justify-between cursor-pointer transition-all ${
                      isHighlighted
                        ? 'bg-primary/10 text-primary font-bold'
                        : isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-foreground hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-muted flex items-center justify-center text-[10px] font-mono text-muted-foreground shrink-0">
                        {idx + 1}
                      </span>
                      <span className="truncate">{waiter}</span>
                    </div>

                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    )}
                  </li>
                );
              })}

              {/* Custom Waiter Option (if typed name does not match existing) */}
              {showCustomOption && (
                <li
                  onClick={() => handleSelect(inputValue)}
                  onMouseEnter={() => setHighlightedIndex(filteredWaiters.length)}
                  className={`px-2.5 py-2 rounded-lg flex items-center justify-between cursor-pointer transition-all border-t border-border/40 ${
                    highlightedIndex === filteredWaiters.length
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold'
                      : 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Use &ldquo;{inputValue.trim()}&rdquo;</span>
                  </div>
                  <kbd className="px-1 py-0.5 bg-background rounded text-[9px] font-mono border border-border shrink-0">
                    Enter
                  </kbd>
                </li>
              )}

              {/* Empty State */}
              {waiters.length === 0 && !showCustomOption && (
                <li className="px-3 py-3 text-center text-muted-foreground text-[11px]">
                  <p className="font-medium text-foreground">No waiters configured</p>
                  <p className="text-[10px] mt-0.5">
                    Type a waiter name above or configure waiters in Settings.
                  </p>
                </li>
              )}
            </ul>

            {/* Footer with hint */}
            <div className="px-2.5 py-1.5 bg-muted/20 border-t border-border/40 text-[10px] text-muted-foreground flex items-center justify-between">
              <span>Press <strong className="text-foreground">Esc</strong> to cancel</span>
              <span><strong className="text-foreground">↵ Enter</strong> to confirm</span>
            </div>
          </div>
        )}
      </div>
    );
  }
);

WaiterCombobox.displayName = 'WaiterCombobox';

