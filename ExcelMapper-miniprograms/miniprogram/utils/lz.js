/**
 * utils/lz.js —— 字符串压缩（模板分享用）
 * 基于 lz-string 的 LZ 压缩算法（https://github.com/pieroxy/lz-string，WTFPL）。
 * 仅保留模板分享需要的两个方法，并把输出字符表换成纯 URL 安全字符，
 * 以便直接放进小程序分享卡片的 path query（不含 + & = # % 等需要转义的字符）。
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const reverseMap = {};

for (let i = 0; i < ALPHABET.length; i++) {
  reverseMap[ALPHABET.charAt(i)] = i;
}

function getBaseValue(ch) {
  const v = reverseMap[ch];
  return v === undefined ? 0 : v;
}

function compress(input) {
  if (input === null || input === undefined) return '';
  const bitsPerChar = 6;
  const getCharFromInt = (a) => ALPHABET.charAt(a);
  let i;
  let value;
  let contextDictionary = {};
  let contextDictionaryToCreate = {};
  let contextC = '';
  let contextWc = '';
  let contextW = '';
  let contextEnlargeIn = 2; // 首个字典项不计入，先补偿
  let contextDictSize = 3;
  let contextNumBits = 2;
  const contextData = [];
  let contextDataVal = 0;
  let contextDataPosition = 0;

  const writeBit = (bit) => {
    contextDataVal = (contextDataVal << 1) | bit;
    if (contextDataPosition === bitsPerChar - 1) {
      contextDataPosition = 0;
      contextData.push(getCharFromInt(contextDataVal));
      contextDataVal = 0;
    } else {
      contextDataPosition++;
    }
  };

  for (let ii = 0; ii < input.length; ii++) {
    contextC = input.charAt(ii);
    if (!Object.prototype.hasOwnProperty.call(contextDictionary, contextC)) {
      contextDictionary[contextC] = contextDictSize++;
      contextDictionaryToCreate[contextC] = true;
    }

    contextWc = contextW + contextC;
    if (Object.prototype.hasOwnProperty.call(contextDictionary, contextWc)) {
      contextW = contextWc;
    } else {
      if (Object.prototype.hasOwnProperty.call(contextDictionaryToCreate, contextW)) {
        if (contextW.charCodeAt(0) < 256) {
          for (i = 0; i < contextNumBits; i++) writeBit(0);
          value = contextW.charCodeAt(0);
          for (i = 0; i < 8; i++) {
            writeBit(value & 1);
            value = value >> 1;
          }
        } else {
          value = 1;
          for (i = 0; i < contextNumBits; i++) {
            writeBit(value);
            value = 0;
          }
          value = contextW.charCodeAt(0);
          for (i = 0; i < 16; i++) {
            writeBit(value & 1);
            value = value >> 1;
          }
        }
        contextEnlargeIn--;
        if (contextEnlargeIn === 0) {
          contextEnlargeIn = Math.pow(2, contextNumBits);
          contextNumBits++;
        }
        delete contextDictionaryToCreate[contextW];
      } else {
        value = contextDictionary[contextW];
        for (i = 0; i < contextNumBits; i++) {
          writeBit(value & 1);
          value = value >> 1;
        }
      }
      contextEnlargeIn--;
      if (contextEnlargeIn === 0) {
        contextEnlargeIn = Math.pow(2, contextNumBits);
        contextNumBits++;
      }
      contextDictionary[contextWc] = contextDictSize++;
      contextW = String(contextC);
    }
  }

  // 输出最后一个 w
  if (contextW !== '') {
    if (Object.prototype.hasOwnProperty.call(contextDictionaryToCreate, contextW)) {
      if (contextW.charCodeAt(0) < 256) {
        for (i = 0; i < contextNumBits; i++) writeBit(0);
        value = contextW.charCodeAt(0);
        for (i = 0; i < 8; i++) {
          writeBit(value & 1);
          value = value >> 1;
        }
      } else {
        value = 1;
        for (i = 0; i < contextNumBits; i++) {
          writeBit(value);
          value = 0;
        }
        value = contextW.charCodeAt(0);
        for (i = 0; i < 16; i++) {
          writeBit(value & 1);
          value = value >> 1;
        }
      }
      contextEnlargeIn--;
      if (contextEnlargeIn === 0) {
        contextEnlargeIn = Math.pow(2, contextNumBits);
        contextNumBits++;
      }
      delete contextDictionaryToCreate[contextW];
    } else {
      value = contextDictionary[contextW];
      for (i = 0; i < contextNumBits; i++) {
        writeBit(value & 1);
        value = value >> 1;
      }
    }
    contextEnlargeIn--;
    if (contextEnlargeIn === 0) {
      contextEnlargeIn = Math.pow(2, contextNumBits);
      contextNumBits++;
    }
  }

  // 结束标记
  value = 2;
  for (i = 0; i < contextNumBits; i++) {
    writeBit(value & 1);
    value = value >> 1;
  }
  // 补齐最后一组 6 bit
  for (;;) {
    contextDataVal = contextDataVal << 1;
    if (contextDataPosition === bitsPerChar - 1) {
      contextData.push(getCharFromInt(contextDataVal));
      break;
    }
    contextDataPosition++;
  }
  return contextData.join('');
}

function decompress(input) {
  if (input === null || input === undefined) return '';
  if (input === '') return null;
  const resetValue = 32;
  const length = input.length;
  const getNextValue = (index) => getBaseValue(input.charAt(index));
  const dictionary = [];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;
  let entry = '';
  const result = [];
  let i;
  let w;
  let bits;
  let resb;
  let c;
  const data = { val: getNextValue(0), position: resetValue, index: 1 };

  const readBits = (bitCount) => {
    let acc = 0;
    let p = 1;
    const max = Math.pow(2, bitCount);
    while (p !== max) {
      resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        data.val = getNextValue(data.index++);
      }
      acc |= (resb > 0 ? 1 : 0) * p;
      p <<= 1;
    }
    return acc;
  };

  for (i = 0; i < 3; i++) dictionary[i] = i;

  bits = readBits(2);
  switch (bits) {
    case 0:
      c = String.fromCharCode(readBits(8));
      break;
    case 1:
      c = String.fromCharCode(readBits(16));
      break;
    case 2:
      return '';
    default:
      return null;
  }
  dictionary[3] = c;
  w = c;
  result.push(c);

  for (;;) {
    if (data.index > length) return '';

    bits = readBits(numBits);
    switch (bits) {
      case 0:
        dictionary[dictSize++] = String.fromCharCode(readBits(8));
        c = dictSize - 1;
        enlargeIn--;
        break;
      case 1:
        dictionary[dictSize++] = String.fromCharCode(readBits(16));
        c = dictSize - 1;
        enlargeIn--;
        break;
      case 2:
        return result.join('');
      default:
        c = bits;
        break;
    }

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits++;
    }

    if (dictionary[c]) {
      entry = dictionary[c];
    } else if (c === dictSize) {
      entry = w + w.charAt(0);
    } else {
      return null;
    }
    result.push(entry);

    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits++;
    }
  }
}

module.exports = { compress, decompress };
