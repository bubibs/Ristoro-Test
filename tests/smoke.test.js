// Smoke test rendering con DOM stub: node tests/smoke.test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class ClassList {
  constructor(el) { this.el = el; }
  add(c) { this.el._classes.add(c); }
  remove(c) { this.el._classes.delete(c); }
  toggle(c, force) {
    if (force === undefined) force = !this.el._classes.has(c);
    if (force) this.el._classes.add(c); else this.el._classes.delete(c);
  }
  contains(c) { return this.el._classes.has(c); }
}

class Element {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this._classes = new Set();
    this.classList = new ClassList(this);
    this.style = {};
    this.dataset = {};
    this._text = '';
    this._html = '';
    this.id = '';
    this.value = '';
    this.hidden = false;
    this.disabled = false;
  }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._classes].join(' '); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() {
    return this._text + this._html.replace(/<[^>]+>/g, ' ') +
      this.children.map(c => c.textContent || '').join('');
  }
  set innerHTML(v) {
    this._html = String(v);
    if (!v) { this.children = []; this._text = ''; return; }
    // Stub minimale: crea figli per gli id presenti nel markup.
    const ids = [...this._html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
    this.children = ids.map(id => { const e = new Element('select'); e.id = id; return e; });
  }
  get innerHTML() { return this._html; }
  appendChild(child) {
    this.children.push(child); child.parentNode = this;
    if (child.id) byId[child.id] = child;
    return child;
  }
  insertBefore(child, ref) {
    const i = this.children.indexOf(ref);
    if (i === -1) this.children.push(child); else this.children.splice(i, 0, child);
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    }
  }
  addEventListener() {}
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const match = (node) => {
      if (!(node instanceof Element)) return false;
      if (sel.startsWith('.')) return node._classes.has(sel.slice(1));
      if (sel.startsWith('#')) return node.id === sel.slice(1);
      return node.tagName === sel.toUpperCase();
    };
    const walk = (node) => {
      node.children.forEach(c => { if (match(c)) out.push(c); walk(c); });
    };
    walk(this);
    return out;
  }
  focus() {}
  click() { if (this.onclick) this.onclick({ stopPropagation() {}, target: this }); }
}

const byId = {};
['app-content', 'sheet-root', 'undo-root', 'offline-bar', 'sync-status', 'menu-btn'].forEach(id => {
  const e = new Element('div'); e.id = id; byId[id] = e;
});
const navItems = ['home', 'work', 'hotels', 'restaurants'].map(view => {
  const b = new Element('button');
  b.className = 'nav-item';
  b.dataset.view = view;
  return b;
});

const documentStub = {
  createElement: (tag) => new Element(tag),
  createTextNode: (text) => { const e = new Element('#text'); e._text = String(text); return e; },
  getElementById: (id) => byId[id] || null,
  querySelector: (sel) => {
    if (sel.startsWith('#')) return byId[sel.slice(1)] || null;
    return documentStub.querySelectorAll(sel)[0] || null;
  },
  querySelectorAll: (sel) => {
    if (sel === '.nav-item') return navItems;
    return [];
  },
  body: new Element('body')
};

const storage = {};
const sandbox = {
  console,
  setTimeout, clearTimeout, Promise, Date, Math, JSON, Object, Array, String, Number, Boolean,
  document: documentStub,
  navigator: { onLine: true },
  location: { search: '?demo=1', protocol: 'http:' },
  localStorage: {
    getItem: k => storage[k] || null,
    setItem: (k, v) => { storage[k] = String(v); }
  },
  fetch: async () => { throw new Error('no network in smoke test'); },
  URL, Blob: class {}, Image: class {},
  alert: () => {}, confirm: () => true
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
sandbox.scrollTo = () => {};
vm.createContext(sandbox);

const root = path.join(__dirname, '..');
vm.runInContext(fs.readFileSync(path.join(root, 'logic.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), sandbox);

setTimeout(() => {
  const text = byId['app-content'].textContent;
  assert.ok(text.includes('Segna qui'), 'home: pulsante Segna qui');
  assert.ok(text.includes('posti'), 'home: statistiche');
  assert.ok(text.includes('Hotel Esempio'), 'home: vicinanze/demo');
  console.log('ok - rendering Home demo');
  console.log('3/3 smoke test superati');
}, 50);
