/**
 * Minimal Pure-JS QR Code Generator (Byte Mode, ECC Level L, Version 1-6)
 * Menghasilkan SVG QR Code standar ISO/IEC 18004 secara 100% offline.
 */
(function (global) {
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x;
    EXP[i + 255] = x;
    LOG[x] = i;
    x = x << 1;
    if (x & 0x100) x ^= 0x11d;
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Array(ecLen).fill(0);
    for (const byte of data) {
      const factor = byte ^ rem.shift();
      rem.push(0);
      if (factor !== 0) {
        for (let i = 0; i < ecLen; i++) {
          rem[i] ^= gfMul(gen[i + 1], factor);
        }
      }
    }
    return rem;
  }

  // Version configs for ECC-L (1 block for v1-v5, 2 blocks for v6)
  // [version, size, totalDataCW, ecPerBlock, blocks, alignPos[]]
  const VERSIONS = [
    null,
    [1, 21, 19, 7, 1, []],
    [2, 25, 34, 10, 1, [6, 18]],
    [3, 29, 55, 15, 1, [6, 22]],
    [4, 33, 80, 20, 1, [6, 26]],
    [5, 37, 108, 26, 1, [6, 30]],
    [6, 41, 136, 18, 2, [6, 34]]
  ];

  function encodeData(text) {
    const bytes = new TextEncoder().encode(text);
    let verCfg = null;
    for (let v = 1; v <= 6; v++) {
      // 4 bits mode + 8 bits len + 8*bytes.length <= totalDataCW * 8
      if (bytes.length + 2 <= VERSIONS[v][2]) {
        verCfg = VERSIONS[v];
        break;
      }
    }
    if (!verCfg) {
      // Truncate safely if extremely long URL
      const shortBytes = bytes.slice(0, 130);
      verCfg = VERSIONS[6];
      return buildCodewords(shortBytes, verCfg);
    }
    return buildCodewords(bytes, verCfg);
  }

  function buildCodewords(bytes, verCfg) {
    const [, , totalDataCW, ecPerBlock, numBlocks] = verCfg;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    // Terminator
    const capBits = totalDataCW * 8;
    for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const dataCW = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataCW.push(byte);
    }
    const padBytes = [0xec, 0x11];
    let p = 0;
    while (dataCW.length < totalDataCW) {
      dataCW.push(padBytes[p++ % 2]);
    }

    const blockDataLen = Math.floor(totalDataCW / numBlocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < numBlocks; b++) {
      const slice = dataCW.slice(b * blockDataLen, (b + 1) * blockDataLen);
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, ecPerBlock));
    }

    const finalCW = [];
    for (let i = 0; i < blockDataLen; i++) {
      for (let b = 0; b < numBlocks; b++) finalCW.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < numBlocks; b++) finalCW.push(ecBlocks[b][i]);
    }
    return { verCfg, finalCW };
  }

  function makeMatrix(text) {
    const { verCfg, finalCW } = encodeData(text);
    const [, size, , , , alignPos] = verCfg;
    const mat = Array.from({ length: size }, () => new Int8Array(size)); // 0=empty, 1=dark, -1=light
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        mat[r][c] = dark ? 1 : -1;
        isFunc[r][c] = 1;
      }
    };

    // Finder patterns + separators
    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const dark =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    for (const r of alignPos) {
      for (const c of alignPos) {
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setMod(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setMod(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setMod(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info areas
    setMod(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) isFunc[8][i] = 1;
      if (!isFunc[i][8]) isFunc[i][8] = 1;
    }
    for (let i = size - 8; i < size; i++) {
      if (!isFunc[8][i]) isFunc[8][i] = 1;
      if (!isFunc[i][8]) isFunc[i][8] = 1;
    }

    // Place data bits with mask 0: (r + c) % 2 === 0
    const allBits = [];
    for (const cw of finalCW) {
      for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    }
    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!isFunc[r][c]) {
            const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            const masked = bit ^ (((r + c) % 2 === 0) ? 1 : 0);
            mat[r][c] = masked ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }

    // Format bits for ECC-L (01) + Mask 0 (000) => 15-bit BCH + XOR 0x5412 = 0x77c4 (111011111000100)
    const fmt = 0x77c4;
    const fmtBit = (i) => ((fmt >> i) & 1) === 1;
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
      const dark = fmtBit(14 - i);
      mat[coords1[i][0]][coords1[i][1]] = dark ? 1 : -1;
    }
    for (let i = 0; i < 8; i++) {
      mat[8][size - 1 - i] = fmtBit(i) ? 1 : -1;
    }
    for (let i = 8; i < 15; i++) {
      mat[size - 15 + i][8] = fmtBit(i) ? 1 : -1;
    }

    return mat;
  }

  global.generateQRSvg = function (text, pixelSize = 110) {
    const mat = makeMatrix(String(text || 'E-UPRAK-SIM'));
    const size = mat.length;
    const quiet = 2;
    const total = size + quiet * 2;
    let paths = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mat[r][c] === 1) {
          paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#000000"/></svg>`;
  };
})(window);
