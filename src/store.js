const STORAGE_KEY = 'albero_genialogico_data_v1';

export function createEmptyTree() {
  return { people: [], relations: [] };
}

export function loadTree() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return createEmptyTree();
  try {
    const parsed = JSON.parse(raw);
    return {
      people: Array.isArray(parsed.people) ? parsed.people : [],
      relations: Array.isArray(parsed.relations) ? parsed.relations : [],
    };
  } catch {
    return createEmptyTree();
  }
}

export function saveTree(tree) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tree));
}

export function addPerson(tree, { name, birthYear = '', notes = '' }) {
  const id = crypto.randomUUID();
  tree.people.push({ id, name: name.trim(), birthYear, notes });
  saveTree(tree);
  return id;
}

export function updatePerson(tree, id, patch) {
  const person = tree.people.find((p) => p.id === id);
  if (!person) return;
  Object.assign(person, patch);
  saveTree(tree);
}

export function deletePerson(tree, id) {
  if (!id) return;

  tree.people = tree.people.filter((person) => person.id !== id);
  tree.relations = tree.relations.filter(
    (rel) => rel.from !== id && rel.to !== id
  );

  saveTree(tree);
}

export function exportTreeJSON(tree) {
  const blob = new Blob([JSON.stringify(tree, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'albero-genealogico.json';
  a.click();
  URL.revokeObjectURL(url);
}

function normalizePair(type, from, to) {
  if (type !== 'spouse') return { from, to };
  const [a, b] = [from, to].sort();
  return { from: a, to: b };
}

export function addRelation(tree, { type, from, to }) {
  if (!from || !to || from === to) return;
  const pair = normalizePair(type, from, to);

  const exists = tree.relations.some(
    (r) => r.type === type && r.from === pair.from && r.to === pair.to
  );
  if (!exists) {
    tree.relations.push({ type, from: pair.from, to: pair.to });
    saveTree(tree);
  }
}

export async function importTreeJSON(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);

  if (!Array.isArray(parsed.people) || !Array.isArray(parsed.relations)) {
    throw new Error('File JSON non valido: mancano persone o relazioni.');
  }

  const cleanTree = {
    people: parsed.people,
    relations: parsed.relations,
  };

  saveTree(cleanTree);
  return cleanTree;
}