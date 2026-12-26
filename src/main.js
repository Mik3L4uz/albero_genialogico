import { loadTree, addPerson, deletePerson, exportTreeJSON } from './store.js';
import './style.css';

const app = document.querySelector('#app');
let tree = loadTree();

const CARD_W = 160;
const CARD_H = 72;
const GAP_X = 40;
const GAP_Y = 70;

function computePositions(people, relations) {
  const levels = new Map();
  people.forEach((p) => levels.set(p.id, 0));

  // Ripete finché i figli non sono sotto i propri genitori
  let changed = true;
  let guard = 0;
  while (changed && guard < people.length) {
    changed = false;
    guard++;
    for (const r of relations) {
      if (r.type !== 'parent') continue;
      const parentLevel = levels.get(r.from) ?? 0;
      const childLevel = levels.get(r.to) ?? 0;
      if (childLevel <= parentLevel) {
        levels.set(r.to, parentLevel + 1);
        changed = true;
      }
    }
  }

  // Raggruppa le persone per livello
  const rows = new Map();
  for (const p of people) {
    const lvl = levels.get(p.id) ?? 0;
    if (!rows.has(lvl)) rows.set(lvl, []);
    rows.get(lvl).push(p);
  }

  // Calcola x e y in pixel
  const positions = new Map();
  let maxX = 600;
  let maxY = 400;

  for (const [lvl, list] of rows.entries()) {
    list.forEach((p, idx) => {
      const x = 40 + idx * (CARD_W + GAP_X);
      const y = 40 + lvl * (CARD_H + GAP_Y);
      positions.set(p.id, { x, y });
      maxX = Math.max(maxX, x + CARD_W + 60);
      maxY = Math.max(maxY, y + CARD_H + 60);
    });
  }

  return { positions, width: maxX, height: maxY };
}

function render() {
  app.innerHTML = `
    <div style="font-family: sans-serif; padding: 20px;">
      <h1>Albero Genealogico</h1>
      <form id="add-form">
        <input name="name" placeholder="Nome e cognome" required />
        <input name="birthYear" placeholder="Anno nascita" />
        <button type="submit">Aggiungi</button>
      </form>
      <h3>Collega persone</h3>
      <div class="rel-box">
        <select id="rel-type">
          <option value="parent">Genitore -> Figlio</option>
          <option value="spouse">Coniuge</option>
        </select>

        <select id="rel-from">
          ${tree.people.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}
        </select>

        <select id="rel-to">
          ${tree.people.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}
        </select>

        <button type="button" id="add-rel-btn">Collega</button>

      <br> <br>
      </div>
      <button id="export-btn" type="button" style="margin-top: 10px;">Esporta JSON</button>
      <input id="import-input" type="file" accept="application/json,.json" />
      `;const { positions, width, height } = computePositions(tree.people, tree.relations);

      const edgesHtml = tree.relations.map((r) => {
        const a = positions.get(r.from);
        const b = positions.get(r.to);
        if (!a || !b) return '';

        if (r.type === 'spouse') {
          // Linea orizzontale tratteggiata tra i centri delle due card
          return `<line class="edge spouse"
            x1="${a.x + CARD_W / 2}" y1="${a.y + CARD_H / 2}"
            x2="${b.x + CARD_W / 2}" y2="${b.y + CARD_H / 2}" />`;
        }

        // Linea dal fondo del genitore alla cima del figlio
        return `<line class="edge parent"
          x1="${a.x + CARD_W / 2}" y1="${a.y + CARD_H}"
          x2="${b.x + CARD_W / 2}" y2="${b.y}" />`;
      }).join('');

      const nodesHtml = tree.people.map((p) => {
        const pos = positions.get(p.id);
        return `
          <div class="node" style="left:${pos.x}px; top:${pos.y}px; width:${CARD_W}px; height:${CARD_H}px;">
            <strong>${p.name}</strong>
            <span>${p.birthYear || '?'}</span>
            <button type="button" class="delete-btn" data-id="${p.id}">Elimina</button>
          </div>
        `;
      }).join('');
    `</div>
  `;

  const addRelBtn = document.querySelector('#add-rel-btn');
    if (addRelBtn) {
      addRelBtn.addEventListener('click', () => {
        const type = document.querySelector('#rel-type').value;
        const from = document.querySelector('#rel-from').value;
        const to = document.querySelector('#rel-to').value;

        if (!from || !to) return;
        if (from === to) {
          alert('Seleziona due persone diverse.');
          return;
        }

        addRelation(tree, { type, from, to });
        render();
  });
}

  document.querySelector('#add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    addPerson(tree, {
      name: data.get('name'),
      birthYear: data.get('birthYear'),
    });
    render();
  });

  document.querySelector('#export-btn').addEventListener('click', () => {
    exportTreeJSON(tree);
    
  });

  document.querySelectorAll('.delete-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    deletePerson(tree, btn.dataset.id);
    render();
  });
  });

  document.querySelector('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    tree = await importTreeJSON(file);
    render();
  } catch (err) {
    alert(err.message);
  } finally {
    e.target.value = '';
  }
  });
}

render();