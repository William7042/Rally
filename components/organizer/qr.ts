/** Byte-mode QR symbols, error correction M, versions 1–6, with a quiet zone. */

const ECC_M = 0;
const QUIET = 4;

interface BlockSpec {
  data: number;
  ecc: number;
}

interface VersionSpec {
  size: number;
  data: number;
  blocks: BlockSpec[];
  remainder: number;
}

const VERSIONS: Record<number, VersionSpec> = {
  1: { size: 21, data: 16, blocks: [{ data: 16, ecc: 10 }], remainder: 0 },
  2: { size: 25, data: 28, blocks: [{ data: 28, ecc: 16 }], remainder: 7 },
  3: { size: 29, data: 44, blocks: [{ data: 44, ecc: 26 }], remainder: 7 },
  4: { size: 33, data: 64, blocks: [{ data: 32, ecc: 18 }, { data: 32, ecc: 18 }], remainder: 7 },
  5: { size: 37, data: 86, blocks: [{ data: 43, ecc: 24 }, { data: 43, ecc: 24 }], remainder: 7 },
  6: {
    size: 41,
    data: 108,
    blocks: [
      { data: 27, ecc: 16 },
      { data: 27, ecc: 16 },
      { data: 27, ecc: 16 },
      { data: 27, ecc: 16 },
    ],
    remainder: 7,
  },
};

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);

function initField(): void {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = value;
    LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

initField();

function mul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function bitLength(value: number): number {
  let bits = 0;
  let rest = value;
  while (rest > 0) {
    bits += 1;
    rest >>>= 1;
  }
  return bits;
}

function bchTypeInfo(data: number): number {
  const generator = 0b10100110111;
  const mask = 0b101010000010010;
  let rest = data << 10;
  while (bitLength(rest) - bitLength(generator) >= 0) {
    rest ^= generator << (bitLength(rest) - bitLength(generator));
  }
  return ((data << 10) | rest) ^ mask;
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], degree: number): number[] {
  const generator = rsGenerator(degree);
  const message = data.concat(new Array<number>(degree).fill(0));
  for (let i = 0; i < data.length; i += 1) {
    const coefficient = message[i];
    if (coefficient === 0) continue;
    for (let j = 0; j < generator.length; j += 1) {
      message[i + j] ^= mul(generator[j], coefficient);
    }
  }
  return message.slice(data.length);
}

function chooseVersion(byteLength: number): VersionSpec {
  for (let version = 1; version <= 6; version += 1) {
    const spec = VERSIONS[version];
    if (4 + 8 + byteLength * 8 <= spec.data * 8) return spec;
  }
  throw new Error("Join link is too long for a QR code.");
}

function encodeData(bytes: number[], capacity: number): number[] {
  const bits: number[] = [];
  const push = (value: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const byte of bytes) push(byte, 8);
  const capacityBits = capacity * 8;
  push(0, Math.min(4, Math.max(0, capacityBits - bits.length)));
  while (bits.length % 8 !== 0) bits.push(0);
  const words: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let word = 0;
    for (let j = 0; j < 8; j += 1) word = (word << 1) | bits[i + j];
    words.push(word);
  }
  for (let pad = 0; words.length < capacity; pad += 1) {
    words.push(pad % 2 === 0 ? 0xec : 0x11);
  }
  return words;
}

function interleave(spec: VersionSpec, words: number[]): number[] {
  let offset = 0;
  const blocks = spec.blocks.map((block) => {
    const data = words.slice(offset, offset + block.data);
    offset += block.data;
    return { data, ecc: rsRemainder(data, block.ecc) };
  });
  const out: number[] = [];
  const dataMax = Math.max(...blocks.map((block) => block.data.length));
  const eccLength = blocks[0]?.ecc.length ?? 0;
  for (let i = 0; i < dataMax; i += 1) {
    for (const block of blocks) {
      if (i < block.data.length) out.push(block.data[i]);
    }
  }
  for (let i = 0; i < eccLength; i += 1) {
    for (const block of blocks) out.push(block.ecc[i]);
  }
  return out;
}

interface Cell {
  dark: boolean;
  function: boolean;
}

function emptyGrid(size: number): Cell[][] {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ dark: false, function: false })),
  );
}

function paint(grid: Cell[][], row: number, col: number, dark: boolean): void {
  const cell = grid[row]?.[col];
  if (!cell) return;
  cell.dark = dark;
  cell.function = true;
}

function drawFinder(grid: Cell[][], top: number, left: number): void {
  for (let row = -1; row <= 7; row += 1) {
    for (let col = -1; col <= 7; col += 1) {
      const y = top + row;
      const x = left + col;
      if (y < 0 || x < 0 || y >= grid.length || x >= grid.length) continue;
      const inside = row >= 0 && row <= 6 && col >= 0 && col <= 6;
      const border = row === 0 || row === 6 || col === 0 || col === 6;
      const core = row >= 2 && row <= 4 && col >= 2 && col <= 4;
      paint(grid, y, x, inside && (border || core));
    }
  }
}

function drawAlignment(grid: Cell[][], row: number, col: number): void {
  for (let y = -2; y <= 2; y += 1) {
    for (let x = -2; x <= 2; x += 1) {
      const edge = Math.max(Math.abs(y), Math.abs(x)) === 2;
      paint(grid, row + y, col + x, edge || (y === 0 && x === 0));
    }
  }
}

function reserveFormat(grid: Cell[][]): void {
  const size = grid.length;
  for (let i = 0; i <= 8; i += 1) {
    paint(grid, i, 8, grid[i][8]?.dark ?? false);
    paint(grid, 8, i, grid[8][i]?.dark ?? false);
  }
  for (let i = 0; i < 8; i += 1) {
    paint(grid, size - 1 - i, 8, false);
    paint(grid, 8, size - 1 - i, false);
  }
  paint(grid, size - 8, 8, true);
}

function drawFunctions(version: number): Cell[][] {
  const size = VERSIONS[version].size;
  const grid = emptyGrid(size);
  drawFinder(grid, 0, 0);
  drawFinder(grid, 0, size - 7);
  drawFinder(grid, size - 7, 0);
  if (version > 1) {
    const positions = [6, size - 7];
    for (const row of positions) {
      for (const col of positions) {
        const overlapsFinder =
          (row < 9 && col < 9) ||
          (row < 9 && col > size - 10) ||
          (row > size - 10 && col < 9);
        if (!overlapsFinder) drawAlignment(grid, row, col);
      }
    }
  }
  for (let i = 0; i < size; i += 1) {
    if (!grid[6][i].function) paint(grid, 6, i, i % 2 === 0);
    if (!grid[i][6].function) paint(grid, i, 6, i % 2 === 0);
  }
  reserveFormat(grid);
  return grid;
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function placeData(grid: Cell[][], codewords: number[]): void {
  const size = grid.length;
  let byteIndex = 0;
  let bitIndex = 7;
  let row = size - 1;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    let walking = true;
    while (walking) {
      for (let offset = 0; offset < 2; offset += 1) {
        const x = col - offset;
        const cell = grid[row][x];
        if (cell.function) continue;
        let dark = false;
        if (byteIndex < codewords.length) dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
        cell.dark = dark;
        bitIndex -= 1;
        if (bitIndex < 0) {
          byteIndex += 1;
          bitIndex = 7;
        }
      }
      const next = row + (upward ? -1 : 1);
      if (next < 0 || next >= size) {
        upward = !upward;
        walking = false;
      } else {
        row = next;
      }
    }
  }
}

function writeFormat(grid: Cell[][], mask: number): void {
  const bits = bchTypeInfo((ECC_M << 3) | mask);
  const size = grid.length;
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >> i) & 1) === 1;
    if (i < 6) grid[i][8].dark = dark;
    else if (i < 8) grid[i + 1][8].dark = dark;
    else grid[size - 15 + i][8].dark = dark;
  }
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >> i) & 1) === 1;
    if (i < 8) grid[8][size - i - 1].dark = dark;
    else if (i < 9) grid[8][15 - i - 1 + 1].dark = dark;
    else grid[8][15 - i - 1].dark = dark;
  }
  grid[size - 8][8].dark = true;
}

function penalty(grid: Cell[][]): number {
  const size = grid.length;
  let score = 0;
  const lineScore = (dark: boolean[]) => {
    let run = 1;
    for (let i = 1; i < dark.length; i += 1) {
      if (dark[i] === dark[i - 1]) {
        run += 1;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  };
  for (let row = 0; row < size; row += 1) lineScore(grid[row].map((cell) => cell.dark));
  for (let col = 0; col < size; col += 1) lineScore(grid.map((row) => row[col].dark));
  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      const value = grid[row][col].dark;
      if (
        value === grid[row][col + 1].dark &&
        value === grid[row + 1][col].dark &&
        value === grid[row + 1][col + 1].dark
      ) {
        score += 3;
      }
    }
  }
  const finder = ["10111010000", "00001011101"];
  const scan = (bits: string) => {
    for (const pattern of finder) {
      let from = 0;
      while (from <= bits.length - pattern.length) {
        const found = bits.indexOf(pattern, from);
        if (found === -1) break;
        score += 40;
        from = found + 1;
      }
    }
  };
  for (let row = 0; row < size; row += 1) scan(grid[row].map((cell) => (cell.dark ? "1" : "0")).join(""));
  for (let col = 0; col < size; col += 1) {
    scan(grid.map((row) => (row[col].dark ? "1" : "0")).join(""));
  }
  let dark = 0;
  for (const row of grid) {
    for (const cell of row) if (cell.dark) dark += 1;
  }
  score += 10 * Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5);
  return score;
}

function applyMask(grid: Cell[][], mask: number): Cell[][] {
  return grid.map((row, y) =>
    row.map((cell, x) => ({
      function: cell.function,
      dark: cell.function ? cell.dark : cell.dark !== maskBit(mask, y, x),
    })),
  );
}

function versionOf(size: number): number {
  return (size - 17) / 4;
}

function buildSymbol(text: string): Cell[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  if (bytes.length > 255) throw new Error("Join link is too long for a QR code.");
  const spec = chooseVersion(bytes.length);
  const version = versionOf(spec.size);
  const codewords = interleave(spec, encodeData(bytes, spec.data));
  const base = drawFunctions(version);
  placeData(base, codewords);
  let best = applyMask(base, 0);
  writeFormat(best, 0);
  let bestScore = penalty(best);
  for (let mask = 1; mask < 8; mask += 1) {
    const candidate = applyMask(base, mask);
    writeFormat(candidate, mask);
    const score = penalty(candidate);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function withQuietZone(grid: Cell[][]): boolean[][] {
  const size = grid.length + QUIET * 2;
  const matrix = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid.length; col += 1) {
      matrix[row + QUIET][col + QUIET] = grid[row][col].dark;
    }
  }
  return matrix;
}

/** Dark modules are true. Includes a 4-module quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  return withQuietZone(buildSymbol(text));
}

export function qrSvg(text: string): string {
  const matrix = qrMatrix(text);
  const size = matrix.length;
  let path = "";
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (matrix[row][col]) path += `M${col} ${row}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#ffffff"/><path fill="#152a3b" d="${path}"/></svg>`;
}
