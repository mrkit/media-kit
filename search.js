// media-kit search box: one way to search a library of photos and videos, for every app.
//
// The box only asks. Each app answers with its own search (an AI image search, words in a photo, a
// transcript) and shows the results in its own grid. Searches run on Enter, not on every key, because a
// search that embeds the query with a model costs more than a keystroke.
//
//   const box = createSearch(el, {
//     placeholder: "What is in it: a dog on a beach, a red car",
//     run: async (q, { signal }) => { ...; return { count: 12 } },   // or { note: "your own words" }
//     clear: () => showEverything(),
//   });
//   box.search("sunset"); box.clear(); box.note("text"); box.focus(); box.value; box.destroy();
//
// "/" from anywhere puts the cursor in the box (unless someone is typing elsewhere); Esc in the box clears
// it. A new search cancels the one still running: run gets an AbortSignal, so pass it on to fetch.

const typing = () => {
  const t = document.activeElement;
  return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
};

export const SEARCH_KEYS = [["/", "Search"], ["Esc", "Clear the search (while in the box)"]];

// What the line under the box says after a search: the count, or the app's own note.
export function searchNote(q, result) {
  if (result && typeof result.note === "string") return result.note;
  if (result && Number.isFinite(result.count)) {
    const n = result.count;
    return n === 0 ? `Nothing found for “${q}”.` : `${n.toLocaleString("en-US")} ${n === 1 ? "match" : "matches"} for “${q}”.`;
  }
  return "";
}

export function createSearch(root, opts = {}) {
  const run = opts.run || (async () => {});
  const active = opts.active || (() => root.isConnected && !root.closest("[hidden]"));
  const form = document.createElement("form");
  form.className = "mk-search";
  form.setAttribute("role", "search");
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "search";
  input.className = "mk-search-input";
  input.placeholder = opts.placeholder || "Search";
  input.setAttribute("aria-label", opts.label || "Search");
  input.enterKeyHint = "search";
  input.spellcheck = false;
  // Not a sign-in field: keep password managers from offering logins here.
  for (const [k, v] of [["data-1p-ignore", ""], ["data-lpignore", "true"], ["data-bwignore", ""], ["data-form-type", "other"]]) input.setAttribute(k, v);
  const button = document.createElement("button");
  button.type = "submit";
  button.className = "mk-search-go";
  button.textContent = opts.button || "Search";
  const note = document.createElement("p");
  note.className = "mk-search-note";
  note.setAttribute("aria-live", "polite");
  form.append(input, button);
  root.append(form, note);
  if (opts.value) input.value = opts.value;

  let ctrl = null, last = "";
  const say = (text, bad = false) => {
    note.textContent = text;
    note.classList.toggle("mk-bad", bad);
  };

  async function search(q) {
    q = String(q ?? "").trim();
    if (input.value.trim() !== q) input.value = q;
    if (!q) return clear();
    ctrl?.abort();
    const mine = (ctrl = new AbortController());
    last = q;
    form.classList.add("mk-busy");
    form.setAttribute("aria-busy", "true");
    say("Searching…");
    try {
      const result = await run(q, { signal: mine.signal });
      if (mine.signal.aborted) return;
      say(searchNote(q, result));
    } catch (e) {
      if (mine.signal.aborted || e?.name === "AbortError") return;
      say(`The search failed: ${e?.message || e}. Try again.`, true);
    } finally {
      if (ctrl === mine) {
        form.classList.remove("mk-busy");
        form.removeAttribute("aria-busy");
        ctrl = null;
      }
    }
  }

  function clear() {
    ctrl?.abort();
    ctrl = null;
    form.classList.remove("mk-busy");
    form.removeAttribute("aria-busy");
    input.value = "";
    say("");
    if (last) {
      last = "";
      opts.clear?.();
    }
  }

  const onSubmit = (e) => {
    e.preventDefault();
    search(input.value);
  };
  const onInputKey = (e) => {
    if (e.key === "Escape" && input.value) {
      e.preventDefault();
      e.stopPropagation();
      clear();
    }
  };
  // The browser's own clear (×) in a search field sends "search" with an empty value.
  const onNative = () => { if (!input.value) clear(); };
  const onKey = (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing() || !active()) return;
    e.preventDefault();
    input.focus();
    input.select();
  };
  form.addEventListener("submit", onSubmit);
  input.addEventListener("keydown", onInputKey);
  input.addEventListener("search", onNative);
  if (opts.slash !== false) document.addEventListener("keydown", onKey);

  return {
    root, input,
    search, clear,
    note: (text) => say(text),
    focus: () => input.focus(),
    get value() { return last; },
    destroy() {
      ctrl?.abort();
      document.removeEventListener("keydown", onKey);
      form.remove();
      note.remove();
    },
  };
}
