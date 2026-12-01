import { describe, expect, it } from 'vitest';
import {
  jsoncLineOf,
  parseFrontmatter,
  parseJsonc,
  parseJsonLarge,
  parseToml,
} from '../../src/core/parsers';

describe('parseJsonc', () => {
  it('주석과 후행 쉼표를 허용한다', () => {
    const text = '{\n  // 주석\n  "a": 1,\n  "b": [1, 2,],\n}';
    const res = parseJsonc(text);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ a: 1, b: [1, 2] });
  });

  it('앞 BOM을 제거하고 파싱한다', () => {
    const res = parseJsonc('\uFEFF{"a":1}');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ a: 1 });
  });

  it('빈 문자열·공백만이면 value:undefined로 성공', () => {
    expect(parseJsonc('')).toEqual({ ok: true, value: undefined });
    expect(parseJsonc('  \n\t ')).toEqual({ ok: true, value: undefined });
  });

  it('깨진 JSON은 PARSE + line/column만 남기고 원문 조각을 버린다', () => {
    const res = parseJsonc('{"k": "SECRET_SENTINEL_PARSE"');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('PARSE');
    expect(typeof res.error.line).toBe('number');
    expect(typeof res.error.column).toBe('number');
    expect(JSON.stringify(res)).not.toContain('SECRET_SENTINEL_PARSE');
  });
});

describe('jsoncLineOf', () => {
  const text = '{\n  "a": 1,\n  "b": {\n    "c": 2\n  }\n}';

  it('키의 1-based 줄 번호를 돌려준다', () => {
    expect(jsoncLineOf(text, ['a'])).toBe(2);
    expect(jsoncLineOf(text, ['b', 'c'])).toBe(4);
  });

  it('없는 키·깨진 텍스트는 undefined', () => {
    expect(jsoncLineOf(text, ['b', 'zzz'])).toBeUndefined();
    expect(jsoncLineOf('not json', ['a'])).toBeUndefined();
  });
});

describe('parseJsonLarge', () => {
  it('정상 JSON을 파싱한다', () => {
    const res = parseJsonLarge('{"x":1}');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ x: 1 });
  });

  it('깨진 JSON은 line/column 없이 PARSE만 남긴다', () => {
    const res = parseJsonLarge('{"k": "SECRET_SENTINEL_PARSE"');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toEqual({ code: 'PARSE' });
    expect(JSON.stringify(res)).not.toContain('SECRET_SENTINEL_PARSE');
  });
});

describe('parseToml', () => {
  it('정상 TOML을 파싱한다', () => {
    const res = parseToml('a = 1\narr = [1, 2]\n[b]\nc = "x"\n');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ a: 1, b: { c: 'x' }, arr: [1, 2] });
  });

  it('깨진 TOML은 원문 조각 없이 PARSE만 남긴다', () => {
    const res = parseToml('key = "SECRET_SENTINEL_PARSE\n');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('PARSE');
    // line/column이 있으면 숫자여야 한다(문자열 원문 조각 금지).
    if (res.error.line !== undefined) expect(typeof res.error.line).toBe('number');
    if (res.error.column !== undefined) expect(typeof res.error.column).toBe('number');
    expect(JSON.stringify(res)).not.toContain('SECRET_SENTINEL_PARSE');
  });
});

describe('parseFrontmatter', () => {
  it('frontmatter를 yaml로 파싱하고 본문은 반환하지 않는다', () => {
    const text = [
      '---',
      'name: my-skill',
      'description: >',
      '  첫 줄',
      '  둘째 줄',
      'version: 1',
      '---',
      '본문에는 비밀이 없어',
    ].join('\n');
    const res = parseFrontmatter(text);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.data).toMatchObject({ name: 'my-skill', version: 1 });
    expect(res.value.data?.description).toBe('첫 줄 둘째 줄\n');
    expect(JSON.stringify(res)).not.toContain('본문에는');
  });

  it('블록 스타일 |는 줄바꿈을 유지한다', () => {
    const text = '---\ndescription: |\n  A\n  B\n---\nbody';
    const res = parseFrontmatter(text);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.data?.description).toBe('A\nB\n');
  });

  it('frontmatter가 없으면 data:undefined다', () => {
    expect(parseFrontmatter('plain body only')).toEqual({ ok: true, value: { data: undefined } });
  });

  it('닫는 구분자가 없으면 data:undefined로 처리한다', () => {
    const res = parseFrontmatter('---\nname: x\n나머지는 본문');
    expect(res).toEqual({ ok: true, value: { data: undefined } });
  });

  it('깨진 YAML frontmatter는 원문 조각 없이 PARSE만 남긴다', () => {
    const res = parseFrontmatter('---\na: "SECRET_SENTINEL_PARSE\n---\nbody');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('PARSE');
    expect(JSON.stringify(res)).not.toContain('SECRET_SENTINEL_PARSE');
  });
});
