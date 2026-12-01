/**
 * core/semver.compareVersions 단위 테스트(리뷰).
 *
 * - 숫자 점 구분 비교(사전순과 어긋나는 1.9.0 vs 1.10.0 포함).
 * - `v` 접두 허용, 프리릴리스는 같은 숫자일 때 릴리스보다 낮음.
 * - 파싱 실패 이름은 정렬에서 뒤로 보내고, 둘 다 실패면 문자열 비교.
 */
import { describe, expect, it } from 'vitest';
import { compareVersions } from '../../src/core/semver';

describe('compareVersions (리뷰)', () => {
  it('숫자 점 구분 비교: 1.10.0 > 1.9.0 (사전순과 반대)', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.9.0', '1.10.0')).toBeLessThan(0);
    expect(compareVersions('1.9.0', '1.9.0')).toBe(0);
  });

  it('빠진 세그먼트는 0으로 본다: 1.0 == 1.0.0', () => {
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.2', '1.1.9')).toBeGreaterThan(0);
  });

  it('v 접두를 허용한다', () => {
    expect(compareVersions('v1.10.0', 'v1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('v1.9.0', '1.10.0')).toBeLessThan(0);
  });

  it('같은 숫자면 프리릴리스가 릴리스보다 낮다', () => {
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '1.0.0-beta')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBeLessThan(0);
  });

  it('파싱 실패는 성공보다 뒤이고, 둘 다 실패면 문자열 비교다', () => {
    expect(compareVersions('weird-name', '1.0.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', 'weird-name')).toBeLessThan(0);
    expect(compareVersions('b-bad', 'a-bad')).toBeGreaterThan(0);
    expect(compareVersions('a-bad', 'a-bad')).toBe(0);
  });

  it('sort 콜백으로 semver 오름차순 정렬이 되고 실패 이름은 맨 뒤다', () => {
    const sorted = ['1.10.0', '1.9.0', '1.0.0', '2.0.0-beta', '1.0.0-beta', 'weird'].sort(compareVersions);
    expect(sorted).toEqual(['1.0.0-beta', '1.0.0', '1.9.0', '1.10.0', '2.0.0-beta', 'weird']);
  });
});
