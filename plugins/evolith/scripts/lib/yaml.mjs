// Parser YAML mínimo, sin dependencias, para el subconjunto que usa evolith.lite.yaml:
// mapas por indentación, listas "- " de escalares o de mapas, listas en línea [a, b],
// escalares entre comillas, números, booleanos, null y comentarios "#".
// No soporta anclas, bloques "|" / ">", ni mapas en línea {a: b} (salvo {} vacío): el validador lo reporta.

export class YamlError extends Error {
  constructor(message, line) {
    super(line ? `línea ${line}: ${message}` : message);
    this.line = line;
  }
}

function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i);
    }
  }
  return text;
}

function splitFlow(inner, line) {
  const items = [];
  let buf = '';
  let quote = null;
  for (const c of inner) {
    if (quote) {
      buf += c;
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      buf += c;
    } else if (c === ',') {
      items.push(buf);
      buf = '';
    } else if (c === '[' || c === '{') {
      throw new YamlError('colecciones anidadas en línea no soportadas', line);
    } else {
      buf += c;
    }
  }
  if (buf.trim() !== '') items.push(buf);
  return items.map((s) => parseScalar(s.trim(), line));
}

export function parseScalar(raw, line) {
  const s = raw.trim();
  if (s === '' || s === '~' || s === 'null') return null;
  if (s.startsWith('"')) {
    if (!s.endsWith('"') || s.length < 2) throw new YamlError('comilla doble sin cerrar', line);
    return JSON.parse(s);
  }
  if (s.startsWith("'")) {
    if (!s.endsWith("'") || s.length < 2) throw new YamlError('comilla simple sin cerrar', line);
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) throw new YamlError('lista en línea sin cerrar', line);
    return splitFlow(s.slice(1, -1), line);
  }
  if (s === '{}') return {};
  if (s.startsWith('{')) throw new YamlError('mapas en línea {…} no soportados', line);
  if (s.startsWith('|') || s.startsWith('>')) throw new YamlError('bloques | y > no soportados', line);
  if (s.startsWith('&') || s.startsWith('*')) throw new YamlError('anclas y alias no soportados', line);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function findKeyColon(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ':' && (i === text.length - 1 || text[i + 1] === ' ')) {
      return i;
    }
  }
  return -1;
}

export function parseYaml(source) {
  const lines = [];
  source.split(/\r?\n/).forEach((rawLine, idx) => {
    if (/^\s*---\s*$/.test(rawLine) && lines.length === 0) return;
    if (rawLine.includes('\t') && /^\s*\t/.test(rawLine)) {
      throw new YamlError('no uses tabuladores para indentar', idx + 1);
    }
    const text = stripComment(rawLine).replace(/\s+$/, '');
    if (text.trim() === '') return;
    lines.push({ indent: text.length - text.trimStart().length, text: text.trim(), line: idx + 1 });
  });

  let pos = 0;

  function parseBlock(indent) {
    const first = lines[pos];
    if (first.text.startsWith('- ') || first.text === '-') return parseSeq(indent);
    return parseMap(indent);
  }

  function parseMap(indent, initial = {}) {
    const obj = initial;
    while (pos < lines.length) {
      const l = lines[pos];
      if (l.indent < indent) break;
      if (l.indent > indent) throw new YamlError('indentación inesperada', l.line);
      if (l.text.startsWith('- ')) break;
      const colon = findKeyColon(l.text);
      if (colon < 0) throw new YamlError(`se esperaba "clave: valor" y llegó "${l.text}"`, l.line);
      const key = parseScalar(l.text.slice(0, colon), l.line);
      if (Object.prototype.hasOwnProperty.call(obj, key)) throw new YamlError(`clave duplicada "${key}"`, l.line);
      const rest = l.text.slice(colon + 1).trim();
      pos++;
      if (rest !== '') {
        obj[key] = parseScalar(rest, l.line);
      } else if (pos < lines.length && lines[pos].indent > indent) {
        obj[key] = parseBlock(lines[pos].indent);
      } else if (pos < lines.length && lines[pos].indent === indent && lines[pos].text.startsWith('- ')) {
        obj[key] = parseSeq(indent);
      } else {
        obj[key] = null;
      }
    }
    return obj;
  }

  function parseSeq(indent) {
    const arr = [];
    while (pos < lines.length) {
      const l = lines[pos];
      if (l.indent !== indent || !(l.text.startsWith('- ') || l.text === '-')) {
        if (l.indent > indent) throw new YamlError('indentación inesperada en la lista', l.line);
        break;
      }
      const rest = l.text === '-' ? '' : l.text.slice(2).trim();
      if (rest === '') {
        pos++;
        arr.push(pos < lines.length && lines[pos].indent > indent ? parseBlock(lines[pos].indent) : null);
        continue;
      }
      const colon = findKeyColon(rest);
      if (colon >= 0 && !rest.startsWith('"') && !rest.startsWith("'") && !rest.startsWith('[')) {
        // Elemento mapa: "- clave: valor" seguido de claves con indentación indent + 2.
        const itemIndent = indent + (l.text.length - rest.length);
        lines[pos] = { indent: itemIndent, text: rest, line: l.line };
        arr.push(parseMap(itemIndent));
      } else {
        arr.push(parseScalar(rest, l.line));
        pos++;
      }
    }
    return arr;
  }

  if (lines.length === 0) return null;
  const result = parseBlock(lines[0].indent);
  if (pos < lines.length) throw new YamlError('contenido inesperado', lines[pos].line);
  return result;
}
