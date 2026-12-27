import './style.css';
import {
  loadTree,
  addPerson,
  updatePerson,
  addRelation,
  deletePerson,
  exportTreeJSON,
  importTreeJSON,
} from './store.js';

const app = document.querySelector('#app');
let tree = loadTree();
let selectedPersonId = null;
let highlightedPersonId = null;

const CARD_W = 176;
const CARD_H = 72;
const GAP_X = 40;
const GAP_Y = 115;

function computePositions(people, relations) {
  const levels = new Map();
  people.forEach((p) => levels.set(p.id, 0));

  let changed = true;
  let guard = 0;
  while (changed && guard < people.length * 2) {
    changed = false;
    guard++;

    // 1. Genitori -> figli (figlio almeno un livello sotto)
    for (const r of relations) {
      if (r.type !== 'parent') continue;
      const pLvl = levels.get(r.from) ?? 0;
      const cLvl = levels.get(r.to) ?? 0;
      if (cLvl <= pLvl) {
        levels.set(r.to, pLvl + 1);
        changed = true;
      }
    }

    // 2. Coniugi -> stesso livello (prendi il massimo per non scavalcare i genitori)
    for (const r of relations) {
      if (r.type !== 'spouse') continue;
      const aLvl = levels.get(r.from) ?? 0;
      const bLvl = levels.get(r.to) ?? 0;
      const maxLvl = Math.max(aLvl, bLvl);
      if (aLvl !== maxLvl) {
        levels.set(r.from, maxLvl);
        changed = true;
      }
      if (bLvl !== maxLvl) {
        levels.set(r.to, maxLvl);
        changed = true;
      }
    }
  }

  // Raggruppa per livello e affianca i coniugi quando possibile
  const rows = new Map();
  for (const p of people) {
    const lvl = levels.get(p.id) ?? 0;
    if (!rows.has(lvl)) rows.set(lvl, []);
    rows.get(lvl).push(p);
  }

  const positions = new Map();
  let maxX = 600;
  let maxY = 400;

  for (const [lvl, list] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    const ordered = orderRowWithSpouses(list, relations);
    ordered.forEach((p, idx) => {
      const x = 40 + idx * (CARD_W + GAP_X);
      const y = 40 + lvl * (CARD_H + GAP_Y);
      positions.set(p.id, { x, y });
      maxX = Math.max(maxX, x + CARD_W + 60);
      maxY = Math.max(maxY, y + CARD_H + 60);
    });
  }

  return { positions, width: maxX, height: maxY };
}

function orderRowWithSpouses(list, relations) {
  const byId = new Map(list.map((p) => [p.id, p]));
  const parentsKey = new Map();

  for (const p of list) {
    const ps = relations
      .filter((r) => r.type === 'parent' && r.to === p.id)
      .map((r) => r.from)
      .sort();
    parentsKey.set(p.id, ps.join('|'));
  }

  const spouseOf = (id) => {
    for (const r of relations) {
      if (r.type !== 'spouse') continue;
      if (r.from === id && byId.has(r.to)) return r.to;
      if (r.to === id && byId.has(r.from)) return r.from;
    }
    return null;
  };

  // Raggruppa i fratelli (stessa chiave genitori) per non spezzarli
  const siblingGroups = new Map();
  for (const p of list) {
    const key = parentsKey.get(p.id) || `solo:${p.id}`;
    if (!siblingGroups.has(key)) siblingGroups.set(key, []);
    siblingGroups.get(key).push(p);
  }

  const used = new Set();
  const out = [];

  for (const group of siblingGroups.values()) {
    for (const p of group) {
      if (used.has(p.id)) continue;
      used.add(p.id);
      out.push(p);

      const mateId = spouseOf(p.id);
      if (mateId && !used.has(mateId)) {
        used.add(mateId);
        out.push(byId.get(mateId));
      }
    }
  }

  return out;
}

function isEdgeHighlighted(fromId, toId) {
  if (!highlightedPersonId) return false;
  return fromId === highlightedPersonId || toId === highlightedPersonId;
}

function getConnectedIds(currentTree, personId) {
  const connected = new Set([personId]);
  for (const r of currentTree.relations) {
    if (r.from === personId) connected.add(r.to);
    if (r.to === personId) connected.add(r.from);
  }
  return connected;
}

function buildEdgesHtml(tree, positions) {
  const parentsOf = new Map(); // childId -> Set(parentId)
  const spouses = [];

  for (const r of tree.relations) {
    if (r.type === 'parent') {
      if (!parentsOf.has(r.to)) parentsOf.set(r.to, new Set());
      parentsOf.get(r.to).add(r.from);
    } else if (r.type === 'spouse') {
      spouses.push([r.from, r.to]);
    }
  }

  const usedChildren = new Set();
  const paths = [];

  // 1. Linee coniugi + "pettine" automatico verso i figli collegati ad almeno uno dei due
  spouses.forEach(([aId, bId], pairIdx) => {
    const posA = positions.get(aId);
    const posB = positions.get(bId);
    if (!posA || !posB) return;

    const left = posA.x < posB.x ? posA : posB;
    const right = posA.x < posB.x ? posB : posA;

    const spouseY = left.y + CARD_H / 2;
    const xLeft = left.x + CARD_W;
    const xRight = right.x;

    // Linea coniugi
    const spouseHi = isEdgeHighlighted(aId, bId) ? ' is-highlighted' : '';
    paths.push(
      `<path class="edge spouse${spouseHi}" d="M ${xLeft} ${spouseY} L ${xRight} ${spouseY}" />`
    );

    // Figli collegati ad almeno uno dei due coniugi (evita duplicati se già usati da un'altra coppia)
    const familyChildren = tree.people
      .map((p) => p.id)
      .filter((childId) => {
        if (usedChildren.has(childId)) return false;
        const ps = parentsOf.get(childId);
        return ps && (ps.has(aId) || ps.has(bId));
      })
      .map((childId) => ({ id: childId, pos: positions.get(childId) }))
      .filter((item) => item.pos);

    if (familyChildren.length === 0) return;

    familyChildren.forEach((c) => usedChildren.add(c.id));

    const leftCenterX = left.x + CARD_W / 2;
    const rightCenterX = right.x + CARD_W / 2;
    const coupleCenterX = (leftCenterX + rightCenterX) / 2;
    const bottomY = left.y + CARD_H;

    const junctionY = bottomY + 18 + (pairIdx % 3) * 8;

    // Quota dedicata alla barra orizzontale di questa coppia
    const busY = junctionY + 18 + (pairIdx % 3) * 14;

    const pairHi = familyChildren.some(
      (c) => isEdgeHighlighted(aId, c.id) || isEdgeHighlighted(bId, c.id)
    )
      ? ' is-highlighted'
      : '';

    // Discesa da entrambi i coniugi fino al punto di unione centrale
    paths.push(`
      <path class="edge parent${pairHi}"
        d="M ${leftCenterX} ${bottomY} L ${leftCenterX} ${junctionY} L ${coupleCenterX} ${junctionY}" />
    `);
    paths.push(`
      <path class="edge parent${pairHi}"
        d="M ${rightCenterX} ${bottomY} L ${rightCenterX} ${junctionY} L ${coupleCenterX} ${junctionY}" />
    `);

    // Barra orizzontale sopra i figli + discesa su ciascun figlio
    const childXs = familyChildren.map((c) => c.pos.x + CARD_W / 2);
    const minX = Math.min(coupleCenterX, ...childXs);
    const maxX = Math.max(coupleCenterX, ...childXs);

    paths.push(`<path class="edge parent${pairHi}" d="M ${coupleCenterX} ${junctionY} L ${coupleCenterX} ${busY}" />`);
    paths.push(`<path class="edge parent${pairHi}" d="M ${minX} ${busY} L ${maxX} ${busY}" />`);

    familyChildren.forEach((c) => {
      const cx = c.pos.x + CARD_W / 2;
      const childHi =
        isEdgeHighlighted(aId, c.id) || isEdgeHighlighted(bId, c.id) ? ' is-highlighted' : '';
      paths.push(`<path class="edge parent${childHi}" d="M ${cx} ${busY} L ${cx} ${c.pos.y}" />`);
    });
  });

  // 2. Fallback raggruppato per genitore (evita grovigli tra fratelli)
  const byParent = new Map();
  for (const r of tree.relations) {
    if (r.type !== 'parent' || usedChildren.has(r.to)) continue;
    if (!positions.has(r.from) || !positions.has(r.to)) continue;
    if (!byParent.has(r.from)) byParent.set(r.from, []);
    byParent.get(r.from).push(r.to);
  }

  let groupIdx = 0;
  for (const [parentId, childIds] of byParent.entries()) {
    const pPos = positions.get(parentId);
    const childPos = childIds.map((id) => positions.get(id)).filter(Boolean);
    if (!pPos || childPos.length === 0) continue;

    const px = pPos.x + CARD_W / 2;
    const py = pPos.y + CARD_H;
    const minChildY = Math.min(...childPos.map((c) => c.y));
    const busY = py + Math.max(24, (minChildY - py) * 0.45) + (groupIdx % 3) * 8;
    groupIdx++;

    const xs = childPos.map((c) => c.x + CARD_W / 2);
    const minX = Math.min(px, ...xs);
    const maxX = Math.max(px, ...xs);

    const parentHi = childIds.some((id) => isEdgeHighlighted(parentId, id)) ? ' is-highlighted' : '';
    paths.push(`<path class="edge parent${parentHi}" d="M ${px} ${py} L ${px} ${busY}" />`);
    paths.push(`<path class="edge parent${parentHi}" d="M ${minX} ${busY} L ${maxX} ${busY}" />`);
    childPos.forEach((c, idx) => {
      const cx = c.x + CARD_W / 2;
      const childHi = isEdgeHighlighted(parentId, childIds[idx]) ? ' is-highlighted' : '';
      paths.push(`<path class="edge parent${childHi}" d="M ${cx} ${busY} L ${cx} ${c.y}" />`);
    });
  }

  return paths.join('');
}

function resolvePersonId(inputValue, people) {
  const match = inputValue.match(/\[([^\]]+)\]\s*$/);
  if (match && people.some((p) => p.id === match[1])) {
    return match[1];
  }
  const clean = inputValue.trim().toLowerCase();
  const byName = people.find((p) => p.name.toLowerCase() === clean);
  return byName ? byName.id : null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getGenderClass(gender) {
  const g = String(gender ?? '').trim().toUpperCase();
  if (g === 'F') return 'gender-f';
  if (g === 'M') return 'gender-m';
  return '';
}

function getRelationsSummary(currentTree, personId) {
  const byId = new Map(currentTree.people.map((p) => [p.id, p]));
  const parents = [];
  const children = [];
  const spouses = [];

  for (const r of currentTree.relations) {
    if (r.type === 'parent' && r.to === personId) {
      const p = byId.get(r.from);
      if (p) parents.push(p.name);
    } else if (r.type === 'parent' && r.from === personId) {
      const c = byId.get(r.to);
      if (c) children.push(c.name);
    } else if (r.type === 'spouse') {
      const mateId = r.from === personId ? r.to : r.to === personId ? r.from : null;
      const m = mateId ? byId.get(mateId) : null;
      if (m) spouses.push(m.name);
    }
  }

  return { parents, children, spouses };
}

function renderDrawerHtml(person) {
  if (!person) return '';

  const { parents, children, spouses } = getRelationsSummary(tree, person.id);
  const g = String(person.gender ?? '').trim().toUpperCase();

  return `
    <div class="drawer-backdrop" id="drawer-backdrop"></div>
    <aside class="person-drawer" aria-label="Dettagli persona">
      <div class="drawer-header">
        <div>
          <h2>${escapeHtml(person.name)}</h2>
          <span class="drawer-meta">ID: ${escapeHtml(person.id)}</span>
        </div>
        <button type="button" class="drawer-close" id="close-drawer-btn" aria-label="Chiudi">✕</button>
      </div>

      <form id="edit-person-form" class="drawer-form">
        <label>
          Nome e cognome
          <input name="name" value="${escapeHtml(person.name)}" required />
        </label>

        <label>
          Anno di nascita
          <input name="birthYear" value="${escapeHtml(person.birthYear || '')}" placeholder="es. 1983" />
        </label>

        <label>
          Sesso
          <select name="gender">
            <option value="" ${g === '' ? 'selected' : ''}>Non specificato</option>
            <option value="M" ${g === 'M' ? 'selected' : ''}>M (Maschio)</option>
            <option value="F" ${g === 'F' ? 'selected' : ''}>F (Femmina)</option>
          </select>
        </label>

        <label>
          Note
          <textarea name="notes" rows="3" placeholder="Note, luoghi, date...">${escapeHtml(person.notes || '')}</textarea>
        </label>

        <div class="drawer-actions">
          <button type="submit">Salva modifiche</button>
          <button type="button" class="danger-outline" id="drawer-delete-btn">Elimina persona</button>
        </div>
      </form>

      <div class="drawer-relations">
        <h3>Collegamenti</h3>
        <p><strong>Genitori:</strong> ${parents.length ? escapeHtml(parents.join(', ')) : 'Nessuno'}</p>
        <p><strong>Coniugi:</strong> ${spouses.length ? escapeHtml(spouses.join(', ')) : 'Nessuno'}</p>
        <p><strong>Figli:</strong> ${children.length ? escapeHtml(children.join(', ')) : 'Nessuno'}</p>
      </div>
    </aside>
  `;
}

function render() {
  if (selectedPersonId && !tree.people.some((p) => p.id === selectedPersonId)) {
    selectedPersonId = null;
  }
  if (highlightedPersonId && !tree.people.some((p) => p.id === highlightedPersonId)) {
    highlightedPersonId = null;
  }

  const connectedSet = highlightedPersonId
    ? getConnectedIds(tree, highlightedPersonId)
    : null;

  const { positions, width, height } = computePositions(tree.people, tree.relations);
  const edgesHtml = buildEdgesHtml(tree, positions);

  const nodesHtml = tree.people.map((p) => {
    const pos = positions.get(p.id);
    if (!pos) return '';
    const genderClass = getGenderClass(p.gender);
    const isSelected = p.id === selectedPersonId ? 'is-selected' : '';
    const genderLabel = p.gender ? ` · ${escapeHtml(String(p.gender).toUpperCase())}` : '';

    const isFocusSource = p.id === highlightedPersonId;
    const isConnected = connectedSet ? connectedSet.has(p.id) : false;
    const isDimmed = connectedSet ? !isConnected : false;

    const focusClass = isFocusSource
      ? 'is-focus-source'
      : isConnected
        ? 'is-connected'
        : isDimmed
          ? 'is-dimmed'
          : '';

    return `
      <div
        class="node ${genderClass} ${isSelected} ${focusClass}"
        data-id="${p.id}"
        style="left:${pos.x}px; top:${pos.y}px; width:${CARD_W}px; height:${CARD_H}px;"
      >
        <strong>${escapeHtml(p.name)}</strong>
        <span>${escapeHtml(p.birthYear || '?')}${genderLabel}</span>
        <div class="node-actions">
          <button
            type="button"
            class="links-btn ${isFocusSource ? 'is-active' : ''}"
            data-id="${p.id}"
            title="Evidenzia connessioni"
          >
            Connessioni
          </button>
          <button type="button" class="delete-btn" data-id="${p.id}">Elimina</button>
        </div>
      </div>
    `;
  }).join('');

  const selectedPerson = selectedPersonId
    ? tree.people.find((p) => p.id === selectedPersonId)
    : null;

  app.innerHTML = `
    <div>
      <h1>Albero Genealogico</h1>

      <form id="add-form">
        <input name="name" placeholder="Nome e cognome" required />
        <input name="birthYear" placeholder="Anno nascita" />
        <select name="gender">
          <option value="">Sesso</option>
          <option value="M">M</option>
          <option value="F">F</option>
        </select>
        <button type="submit">Aggiungi</button>
      </form>

      <div style="margin-top: 12px;">
        <select id="rel-type">
          <option value="parent">Genitore --&gt; Figlio</option>
          <option value="spouse">Coniuge</option>
        </select>

        <input
          id="rel-from"
          list="people-datalist"
          placeholder="Cerca prima persona..."
          autocomplete="off"
        />
        <input
          id="rel-to"
          list="people-datalist"
          placeholder="Cerca seconda persona..."
          autocomplete="off"
        />

        <datalist id="people-datalist">
          ${tree.people.map((p) => `
            <option value="${escapeHtml(p.name)} [${p.id}]" label="${escapeHtml(p.birthYear || '')}"></option>
          `).join('')}
        </datalist>

        <button type="button" id="add-rel-btn" ${tree.people.length < 2 ? 'disabled' : ''}>Collega</button>
      </div>

      <div style="margin-top: 12px;">
        <button type="button" id="export-btn">Esporta JSON</button>
        <input id="import-input" type="file" accept="application/json,.json" />
      </div>

      <div class="tree-canvas" style="width:${width}px; height:${height}px;">
        <svg class="edges" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
          ${edgesHtml}
        </svg>
        ${nodesHtml}
      </div>

      ${renderDrawerHtml(selectedPerson)}
    </div>
  `;

  document.querySelector('#add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    addPerson(tree, {
      name: data.get('name'),
      birthYear: data.get('birthYear'),
      gender: data.get('gender'),
    });
    render();
  });

  document.querySelector('#add-rel-btn').addEventListener('click', () => {
    const type = document.querySelector('#rel-type').value;
    const fromRaw = document.querySelector('#rel-from').value;
    const toRaw = document.querySelector('#rel-to').value;

    const from = resolvePersonId(fromRaw, tree.people);
    const to = resolvePersonId(toRaw, tree.people);

    if (!from || !to) {
      alert("Seleziona due persone valide dall'elenco.");
      return;
    }
    if (from === to) {
      alert('Seleziona due persone diverse.');
      return;
    }

    addRelation(tree, { type, from, to });
    render();
  });

  document.querySelector('#export-btn').addEventListener('click', () => {
    exportTreeJSON(tree);
  });

  document.querySelector('#import-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      tree = await importTreeJSON(file);
      selectedPersonId = null;
      highlightedPersonId = null;
      render();
    } catch (err) {
      alert(err.message);
    } finally {
      e.target.value = '';
    }
  });

  document.querySelectorAll('.node').forEach((nodeEl) => {
    nodeEl.addEventListener('click', () => {
      selectedPersonId = nodeEl.dataset.id;
      render();
    });
  });

  document.querySelectorAll('.links-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      highlightedPersonId = highlightedPersonId === id ? null : id;
      render();
    });
  });

  document.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      deletePerson(tree, id);
      if (selectedPersonId === id) selectedPersonId = null;
      if (highlightedPersonId === id) highlightedPersonId = null;
      render();
    });
  });

  if (selectedPerson) {
    const closeDrawer = () => {
      selectedPersonId = null;
      render();
    };

    document.querySelector('#drawer-backdrop')?.addEventListener('click', closeDrawer);
    document.querySelector('#close-drawer-btn')?.addEventListener('click', closeDrawer);

    document.querySelector('#edit-person-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(e.target);
      updatePerson(tree, selectedPerson.id, {
        name: data.get('name'),
        birthYear: data.get('birthYear'),
        gender: data.get('gender'),
        notes: data.get('notes'),
      });
      render();
    });

    document.querySelector('#drawer-delete-btn')?.addEventListener('click', () => {
      deletePerson(tree, selectedPerson.id);
      if (highlightedPersonId === selectedPerson.id) highlightedPersonId = null;
      selectedPersonId = null;
      render();
    });
  }
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && selectedPersonId) {
    selectedPersonId = null;
    render();
  }
});

render();