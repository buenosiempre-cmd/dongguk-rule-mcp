'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { frameTimes, retime } = require('../scripts/intro-video/webp-speed.cjs');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS ${name}`);
}

// 시험용 WebP: 머리 청크 둘과 프레임 청크 셋. 그림 데이터 자리에는 아무 바이트나 넣는다.
function chunk(type, payload) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(payload.length, 4);
  return Buffer.concat([head, payload, Buffer.alloc(payload.length % 2)]);
}
function frame(duration, data) {
  const head = Buffer.alloc(16);
  head[12] = duration & 0xff;
  head[13] = (duration >> 8) & 0xff;
  head[14] = (duration >> 16) & 0xff;
  return chunk('ANMF', Buffer.concat([head, Buffer.from(data)]));
}
function webp(durations) {
  // 홀수 길이 청크(뒤에 채움 바이트 1개)를 일부러 섞는다.
  const body = Buffer.concat([chunk('VP8X', Buffer.alloc(10)), chunk('ANIM', Buffer.alloc(6)), ...durations.map((d, i) => frame(d, `picture-${i}${i % 2 ? '!' : ''}`))]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

check('프레임마다 표시 시간을 읽는다', () => {
  assert.deepEqual(frameTimes(webp([67, 67, 536])).map(item => item.duration), [67, 67, 536]);
  assert.deepEqual(frameTimes(webp([70000])).map(item => item.duration), [70000]);
});

check('1.1배: 전체 길이가 1.1로 나눈 값이 되고, 반올림 오차가 쌓이지 않는다', () => {
  const source = webp([67, 67, 536]);
  const result = retime(source, 1.1);
  assert.equal(result.before, 670);
  assert.equal(result.after, Math.round(670 / 1.1));
  assert.deepEqual(frameTimes(result.buffer).map(item => item.duration), [61, 61, 487]);
  const many = retime(webp(new Array(380).fill(67)), 1.1);
  assert.equal(many.after, Math.round((380 * 67) / 1.1));
  assert.ok(frameTimes(many.buffer).every(item => item.duration === 60 || item.duration === 61));
});

check('표시 시간 자리 말고는 한 바이트도 바뀌지 않는다', () => {
  const source = webp([67, 134, 201, 335]);
  const result = retime(source, 1.1);
  assert.equal(result.buffer.length, source.length);
  const slots = new Set(frameTimes(source).flatMap(item => [item.at, item.at + 1, item.at + 2]));
  for (let i = 0; i < source.length; i++) if (!slots.has(i)) assert.equal(result.buffer[i], source[i], `byte ${i}`);
  // 입력 버퍼는 그대로다.
  assert.deepEqual(frameTimes(source).map(item => item.duration), [67, 134, 201, 335]);
  assert.ok(retime(source, 1).buffer.equals(source));
});

check('표시 시간은 1ms 아래로 내려가지 않는다', () => {
  assert.deepEqual(frameTimes(retime(webp([1, 1, 1]), 10).buffer).map(item => item.duration), [1, 1, 1]);
});

check('WebP가 아니거나 프레임이 없으면 고치지 않고 알린다', () => {
  assert.throws(() => retime(Buffer.from('not a webp file at all'), 1.1), /WebP 파일이 아닙니다/);
  assert.throws(() => retime(webp([]), 1.1), /프레임 없음/);
  assert.throws(() => retime(webp([67]), 0), /0보다 큰 수/);
  assert.throws(() => retime(webp([67]), Number.NaN), /0보다 큰 수/);
});

check('README 하이라이트는 1280×720, 388프레임, 1.1배속(25.4초)이다', () => {
  const file = path.join(__dirname, '..', 'docs', 'assets', 'usage-demo.webp');
  // 배포 묶음에는 영상이 들어가지 않는다. 저장소에서 돌릴 때만 확인한다.
  if (!fs.existsSync(file)) return;
  const buffer = fs.readFileSync(file);
  const frames = frameTimes(buffer);
  assert.equal(frames.length, 388);
  // 원본 길이 27,939ms(프레임 380개가 67ms)를 1.1로 나눈 값.
  assert.equal(frames.reduce((sum, item) => sum + item.duration, 0), Math.round(27939 / 1.1));
  const vp8x = buffer.indexOf('VP8X', 12, 'latin1');
  assert.ok(vp8x > 0);
  const width = 1 + (buffer[vp8x + 12] | (buffer[vp8x + 13] << 8) | (buffer[vp8x + 14] << 16));
  const height = 1 + (buffer[vp8x + 15] | (buffer[vp8x + 16] << 8) | (buffer[vp8x + 17] << 16));
  assert.deepEqual([width, height], [1280, 720]);
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.match(readme, /하이라이트\(소리 없음, 1\.1배속\)/);
});

console.log(`WebP speed: ${passed} passed`);
