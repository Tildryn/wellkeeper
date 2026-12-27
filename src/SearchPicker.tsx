import { useState, useRef, useEffect, useMemo, useId } from "react";
import "./BanModal.css";
import "./SearchPicker.css";
import { fuzzyRank } from "./fuzzy";

// As many matches as are listed at once. Anything past the first few dozen is
// better found by typing another letter.
const MAX_OPTIONS = 60;

interface SearchPickerProps<T> {
  label: string;
  placeholder: string;
  // What the list is of, for a screen reader, and what it says with no match.
  listLabel: string;
  noMatch: string;
  // Null while they are being loaded.
  items: T[] | null;
  error?: string | null;
  // `textOf` is what typing searches. It has to be the same function each time.
  textOf: (item: T) => string;
  // What a row shows, made of the search-picker classes.
  row: (item: T) => React.ReactNode;
  onOpen: () => void;
  onPick: (item: T) => void;
}

// A combobox over a list of things from the game, filtered as you type.
function SearchPicker<T extends { id: string }>(
  { label, placeholder, listLabel, noMatch, items, error = null, textOf, row, onOpen, onPick }: SearchPickerProps<T>
) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => fuzzyRank(query, items ?? [], textOf).slice(0, MAX_OPTIONS), [query, items, textOf]);

  // jsdom has no scrollIntoView, hence the ?. on the call itself.
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  function show() {
    if (!open) { setOpen(true); onOpen(); }
  }

  function pick(item: T) {
    onPick(item);
    setQuery("");
    setActive(0);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
      if (matches.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter") {
      if (open && matches[active]) { e.preventDefault(); pick(matches[active]); }
    } else if (e.key === "Escape" && open) {
      // Closes the list, not the window: stopped here so the dialog's own
      // Escape handler does not see it.
      e.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="search-picker">
      <label className="ban-modal__label" htmlFor={`${listId}-input`}>{label}</label>
      <input
        id={`${listId}-input`}
        className="ban-modal__input"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${listId}-${matches[active].id}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0); show(); }}
        onFocus={show}
        onClick={show}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <ul className="search-picker__list" role="listbox" id={listId} aria-label={listLabel} ref={listRef}>
          {error && <li className="search-picker__note" role="alert">{error}</li>}
          {!error && items === null && <li className="search-picker__note">Loading…</li>}
          {!error && items !== null && matches.length === 0 && <li className="search-picker__note">{noMatch}</li>}
          {matches.map((item, i) => (
            <li
              key={item.id}
              id={`${listId}-${item.id}`}
              role="option"
              aria-selected={i === active}
              className={`search-picker__option${i === active ? " search-picker__option--active" : ""}`}
              // mousedown, and prevented: a click would land after the
              // input's blur had already closed the list.
              onMouseDown={(e) => { e.preventDefault(); pick(item); }}
              onMouseEnter={() => setActive(i)}
            >
              {row(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default SearchPicker;
