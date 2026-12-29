// One request per data file. Every component asks for the same few JSON files; in the browser the
// first request is shared and each caller gets its own copy, so no component can change another's
// data. A failed request is forgotten, so a retry fetches again. Outside a browser (unit tests,
// which swap fetch per test) nothing is cached.
const pending = new Map();

function load(url) {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  });
}

export function getJSON(url) {
  if (typeof document === 'undefined') return load(url);
  const key = new URL(String(url), document.baseURI).href;
  if (!pending.has(key)) {
    pending.set(key, load(url).catch((err) => { pending.delete(key); throw err; }));
  }
  return pending.get(key).then((d) => structuredClone(d));
}
