#!/usr/bin/env node
'use strict';
/**
 * 움직이는 WebP의 재생 속도를 바꿉니다. 프레임마다 적힌 표시 시간만 고치고
 * 그림 데이터는 건드리지 않으므로 화질·해상도·파일 크기가 그대로입니다.
 *
 *   node scripts/intro-video/webp-speed.cjs <입력.webp> <출력.webp> <배속>
 *   예: node scripts/intro-video/webp-speed.cjs docs/assets/usage-demo.webp docs/assets/usage-demo.webp 1.1
 *
 * 이미 배속을 바꾼 파일에 다시 돌리면 그만큼 더 빨라집니다. 원본에서 한 번만 돌리세요.
 */
const fs = require('node:fs');

const read24 = (buffer, at) => buffer[at] | (buffer[at + 1] << 8) | (buffer[at + 2] << 16);
function write24(buffer, at, value) {
  buffer[at] = value & 0xff;
  buffer[at + 1] = (value >> 8) & 0xff;
  buffer[at + 2] = (value >> 16) & 0xff;
}

// ANMF(프레임) 청크마다 표시 시간(ms, 3바이트)이 적힌 자리를 찾습니다.
function frameTimes(buffer) {
  if (buffer.length < 12 || buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('WebP 파일이 아닙니다.');
  }
  const frames = [];
  let at = 12;
  while (at + 8 <= buffer.length) {
    const type = buffer.toString('latin1', at, at + 4);
    const size = buffer.readUInt32LE(at + 4);
    // ANMF 본문: X(3) Y(3) 너비-1(3) 높이-1(3) 표시 시간(3) 플래그(1) 그림 데이터…
    if (type === 'ANMF') {
      if (size < 16 || at + 8 + 16 > buffer.length) throw new Error('프레임 청크가 잘렸습니다.');
      frames.push({ at: at + 8 + 12, duration: read24(buffer, at + 8 + 12) });
    }
    at += 8 + size + (size % 2);
  }
  return frames;
}

// 표시 시간을 배속으로 나눕니다. 프레임마다 따로 반올림하면 오차가 쌓이므로
// 누적 시간을 기준으로 맞춥니다. 새 버퍼를 돌려주고 입력은 바꾸지 않습니다.
function retime(buffer, factor) {
  if (!(factor > 0) || !Number.isFinite(factor)) throw new Error('배속은 0보다 큰 수여야 합니다.');
  const out = Buffer.from(buffer);
  const frames = frameTimes(out);
  if (!frames.length) throw new Error('움직이는 WebP가 아닙니다(프레임 없음).');
  let before = 0;
  let after = 0;
  for (const frame of frames) {
    before += frame.duration;
    const next = Math.min(0xffffff, Math.max(1, Math.round(before / factor) - after));
    write24(out, frame.at, next);
    after += next;
  }
  return { buffer: out, frames: frames.length, before, after };
}

if (require.main === module) {
  const [input, output, factor] = process.argv.slice(2);
  if (!input || !output || !factor) {
    console.error('쓰는 법: node scripts/intro-video/webp-speed.cjs <입력.webp> <출력.webp> <배속>');
    process.exit(2);
  }
  const result = retime(fs.readFileSync(input), Number(factor));
  fs.writeFileSync(output, result.buffer);
  console.log(JSON.stringify({ frames: result.frames, beforeMs: result.before, afterMs: result.after, bytes: result.buffer.length }));
}

module.exports = { frameTimes, retime };
