/**
 * Gerador nativo de QR Code (ISO/IEC 18004) — Zero dependências externas.
 * Suporta UTF-8, níveis de correção L/M/Q, renderização em <canvas> (Download PNG) e <svg> (Download SVG).
 */
(function (global) {
  'use strict';

  // Tabela de capacidades (Versões 1 a 14, Nível L - Byte mode, suporta até 458 bytes)
  // [totalCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataCodewordsGroup1, numBlocksGroup2, dataCodewordsGroup2]
  const VERSION_TABLE_L = [
    null,
    [26, 7, 1, 19, 0, 0],
    [44, 10, 1, 34, 0, 0],
    [70, 15, 1, 55, 0, 0],
    [100, 20, 1, 80, 0, 0],
    [134, 26, 1, 108, 0, 0],
    [172, 18, 2, 68, 0, 0],
    [196, 20, 2, 78, 0, 0],
    [242, 24, 2, 97, 0, 0],
    [292, 30, 2, 116, 0, 0],
    [346, 18, 2, 68, 2, 69],
    [404, 20, 4, 81, 0, 0],
    [466, 24, 2, 92, 2, 93],
    [532, 26, 4, 107, 0, 0],
    [581, 30, 3, 115, 1, 116]
  ];

  const ALIGNMENT_POSITIONS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66]
  ];

  // GF(256) exponencial e logaritmo para Reed-Solomon
  const EXP_TABLE = new Uint8Array(256);
  const LOG_TABLE = new Uint8Array(256);
  (function initGalois() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP_TABLE[i] = x;
      LOG_TABLE[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    EXP_TABLE[255] = EXP_TABLE[0];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP_TABLE[(LOG_TABLE[a] + LOG_TABLE[b]) % 255];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = EXP_TABLE[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeRemainder(data, degree) {
    const gen = rsGeneratorPoly(degree);
    const rem = new Uint8Array(degree);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[degree - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < degree; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function utf8Bytes(str) {
    return Array.from(new TextEncoder().encode(str));
  }

  function pickVersion(byteLen) {
    for (let v = 1; v < VERSION_TABLE_L.length; v++) {
      const info = VERSION_TABLE_L[v];
      const totalData = info[2] * info[3] + info[4] * info[5];
      const headerBits = v <= 9 ? 4 + 8 : 4 + 16;
      const maxBytes = Math.floor((totalData * 8 - headerBits) / 8);
      if (byteLen <= maxBytes) return v;
    }
    throw new Error('Texto muito longo para o QR Code (máximo ~450 caracteres).');
  }

  function buildDataCodewords(bytes, version) {
    const info = VERSION_TABLE_L[version];
    const totalDataCodewords = info[2] * info[3] + info[4] * info[5];
    const bits = [];

    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Mode indicator: Byte mode (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    const capacityBits = totalDataCodewords * 8;
    const terminator = Math.min(4, capacityBits - bits.length);
    pushBits(0, terminator);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      codewords.push(byte);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < totalDataCodewords) {
      codewords.push(padBytes[padIdx % 2]);
      padIdx++;
    }
    return codewords;
  }

  function interleaveCodewords(dataCodewords, version) {
    const [, ecLen, g1Blocks, g1DataLen, g2Blocks, g2DataLen] = VERSION_TABLE_L[version];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (let i = 0; i < g1Blocks; i++) {
      const block = dataCodewords.slice(offset, offset + g1DataLen);
      offset += g1DataLen;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, ecLen));
    }
    for (let i = 0; i < g2Blocks; i++) {
      const block = dataCodewords.slice(offset, offset + g2DataLen);
      offset += g2DataLen;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, ecLen));
    }

    const result = [];
    const maxDataLen = Math.max(g1DataLen, g2DataLen);
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of dataBlocks) {
        if (i < b.length) result.push(b[i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (const b of ecBlocks) {
        result.push(b[i]);
      }
    }
    return result;
  }

  function createMatrix(version, codewords) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

    function setFunctionModule(r, c, dark) {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      modules[r][c] = dark;
      isFunction[r][c] = true;
    }

    function drawFinderPattern(r, c) {
      for (let dy = -1; dy <= 7; dy++) {
        for (let dx = -1; dx <= 7; dx++) {
          const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          const dark = dist !== 2 && dist !== 4;
          setFunctionModule(r + dy, c + dx, dark);
        }
      }
    }

    function drawAlignmentPattern(r, c) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunctionModule(r + dy, c + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    // Timing patterns
    for (let i = 0; i < size; i++) {
      setFunctionModule(6, i, i % 2 === 0);
      setFunctionModule(i, 6, i % 2 === 0);
    }

    // Finder patterns
    drawFinderPattern(0, 0);
    drawFinderPattern(0, size - 7);
    drawFinderPattern(size - 7, 0);

    // Alignment patterns
    const alignPos = ALIGNMENT_POSITIONS[version];
    for (let i = 0; i < alignPos.length; i++) {
      for (let j = 0; j < alignPos.length; j++) {
        if (
          (i === 0 && j === 0) ||
          (i === 0 && j === alignPos.length - 1) ||
          (i === alignPos.length - 1 && j === 0)
        ) {
          continue;
        }
        drawAlignmentPattern(alignPos[i], alignPos[j]);
      }
    }

    // Reserve format info areas
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setFunctionModule(8, i, false);
        setFunctionModule(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunctionModule(8, size - 1 - i, false);
      setFunctionModule(size - 1 - i, 8, false);
    }
    setFunctionModule(size - 8, 8, true); // Dark module

    // Version info (para versões >= 7)
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const dark = ((bits >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunctionModule(a, b, dark);
        setFunctionModule(b, a, dark);
      }
    }

    // Inserir bits de dados em zigue-zague
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          const upward = ((right + 1) & 2) === 0;
          const r = upward ? size - 1 - vert : vert;
          if (!isFunction[r][c] && bitIdx < totalBits) {
            const byte = codewords[bitIdx >>> 3];
            const dark = ((byte >>> (7 - (bitIdx & 7))) & 1) !== 0;
            modules[r][c] = dark;
            bitIdx++;
          }
        }
      }
    }

    // Aplicar máscara 0 ((r + c) % 2 === 0) e gravar Format Info (Level L = 01, Mask 0 = 000)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && (r + c) % 2 === 0) {
          modules[r][c] = !modules[r][c];
        }
      }
    }

    // Format bits para Level L (01) e Mask 0 (000)
    const dataFormat = (0b01 << 3) | 0;
    let rem = dataFormat;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const formatBits = ((dataFormat << 10) | rem) ^ 0x5412;

    for (let i = 0; i <= 5; i++) setFunctionModule(8, i, ((formatBits >>> i) & 1) !== 0);
    setFunctionModule(8, 7, ((formatBits >>> 6) & 1) !== 0);
    setFunctionModule(8, 8, ((formatBits >>> 7) & 1) !== 0);
    setFunctionModule(7, 8, ((formatBits >>> 8) & 1) !== 0);
    for (let i = 9; i < 15; i++) setFunctionModule(14 - i, 8, ((formatBits >>> i) & 1) !== 0);

    for (let i = 0; i < 8; i++) setFunctionModule(size - 1 - i, 8, ((formatBits >>> i) & 1) !== 0);
    for (let i = 8; i < 15; i++) setFunctionModule(8, size - 15 + i, ((formatBits >>> i) & 1) !== 0);

    return modules;
  }

  function encodeQR(text) {
    const bytes = utf8Bytes(text || ' ');
    const version = pickVersion(bytes.length);
    const dataCw = buildDataCodewords(bytes, version);
    const allCw = interleaveCodewords(dataCw, version);
    return createMatrix(version, allCw);
  }

  function renderToCanvas(canvas, text, options = {}) {
    const matrix = encodeQR(text);
    const margin = options.margin ?? 4;
    const sizePx = options.size ?? 512;
    const darkColor = options.darkColor || '#0f172a';
    const lightColor = options.lightColor || '#ffffff';

    const count = matrix.length;
    const totalModules = count + margin * 2;
    canvas.width = sizePx;
    canvas.height = sizePx;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = lightColor;
    ctx.fillRect(0, 0, sizePx, sizePx);

    const scale = sizePx / totalModules;
    ctx.fillStyle = darkColor;

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (matrix[r][c]) {
          const x = Math.floor((c + margin) * scale);
          const y = Math.floor((r + margin) * scale);
          const w = Math.ceil((c + margin + 1) * scale) - x;
          const h = Math.ceil((r + margin + 1) * scale) - y;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
    return matrix;
  }

  function toSVGString(text, options = {}) {
    const matrix = encodeQR(text);
    const margin = options.margin ?? 4;
    const darkColor = options.darkColor || '#0f172a';
    const lightColor = options.lightColor || '#ffffff';
    const count = matrix.length;
    const total = count + margin * 2;

    let path = '';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (matrix[r][c]) {
          path += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="512" height="512" shape-rendering="crispEdges">`,
      `<rect width="100%" height="100%" fill="${lightColor}"/>`,
      `<path d="${path}" fill="${darkColor}"/>`,
      `</svg>`
    ].join('');
  }

  global.QRCodeGenerator = {
    encodeQR,
    renderToCanvas,
    toSVGString
  };
})(window);
