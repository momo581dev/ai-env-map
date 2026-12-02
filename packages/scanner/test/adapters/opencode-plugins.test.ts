/**
 * opencode 플러그인 소스별 활성 판정(3b 단계).
 *
 * - 서버 플러그인: plugins/·plugin/ 디렉터리의 .ts/.js 파일(자동 로드,
 *   enabled true), opencode.json(c) plugin 배열(via 'config', enabled true).
 * - TUI 전용: tui.json plugin 배열, pluginKind 'tui', plugin_enabled 맵 판정.
 * - 픽스처·ctx 생성은 helpers/opencode-plugins-fixture.ts를 쓴다. 실제 홈은
 *   읽지 않는다.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { AdapterOutput } from '../../src/context';
import type { PluginNode, ToolNode } from '@ai-env/schema';
import { opencodeAdapter } from '../../src/adapters/opencode';
import { makeOpenCodePluginCtx, makeOpenCodePluginHome } from './helpers/opencode-plugins-fixture';

const PLUGIN = (name: string): string => `plugin:opencode:-:${name}`;

describe('opencode 플러그인 소스 판정(전역)', () => {
  let home: string;
  let out: AdapterOutput;

  beforeAll(async () => {
    home = await makeOpenCodePluginHome();
    out = await opencodeAdapter.scan(makeOpenCodePluginCtx(home), { kind: 'global' });
  });

  const pluginNode = (name: string): PluginNode | undefined =>
    out.nodes.find((n): n is PluginNode => n.id === PLUGIN(name));

  it('plugins/ .js 파일: server·enabled true(자동 로드)', () => {
    const node = pluginNode('dir-file.js');
    expect(node?.pluginKind).toBe('server');
    expect(node?.enabled).toBe(true);
  });

  it('plugin/ (단수) 디렉터리의 .ts 파일도 server·enabled true', () => {
    const node = pluginNode('alt-server.ts');
    expect(node?.pluginKind).toBe('server');
    expect(node?.enabled).toBe(true);
  });

  it('plugins/ 디렉터리 엔트리(확장자 없음): server·enabled unknown', () => {
    const node = pluginNode('solo-dir');
    expect(node?.pluginKind).toBe('server');
    expect(node?.enabled).toBe('unknown');
  });

  it('opencode.jsonc plugin 배열: npm 이름은 server·via config·enabled true', () => {
    const node = pluginNode('@scope/oc-npm-plugin');
    expect(node?.pluginKind).toBe('server');
    expect(node?.enabled).toBe(true);
    expect(node?.occurrences[0]?.via).toBe('config');
    expect(node?.occurrences[0]?.evidence[0]?.file).toBe('~/.config/opencode/opencode.jsonc');
    expect(node?.occurrences[0]?.evidence[0]?.keyPath).toBe('plugin');
  });

  it('opencode.jsonc plugin 배열의 경로는 디렉터리 엔트리와 합쳐진다(occurrence 추가)', () => {
    const node = pluginNode('dir-file.js');
    const vias = node?.occurrences.map((o) => o.via ?? '-');
    expect(vias).toContain('config');
    const configOcc = node?.occurrences.find((o) => o.via === 'config');
    expect(configOcc?.evidence[0]?.file).toBe('~/.config/opencode/opencode.jsonc');
  });

  it('tui.json TUI 전용: pluginKind tui, plugin_enabled 값으로 판정', () => {
    const only = pluginNode('tui-only.ts');
    expect(only?.pluginKind).toBe('tui');
    expect(only?.enabled).toBe(true);
    const off = pluginNode('tui-off.ts');
    expect(off?.pluginKind).toBe('tui');
    expect(off?.enabled).toBe(false);
  });

  it('tui.json TUI 전용: plugin_enabled에 없으면 미지정(unknown)', () => {
    const node = pluginNode('tui-unknown.ts');
    expect(node?.pluginKind).toBe('tui');
    expect(node?.enabled).toBe('unknown');
  });

  it('TUI 참조가 디렉터리 엔트리와 이름이 같으면 server 노드 하나로 유지', () => {
    expect(out.nodes.some((n) => n.id === PLUGIN('dir-file.js') && n.kind === 'plugin')).toBe(true);
    expect(out.nodes.filter((n) => n.name === 'dir-file.js')).toHaveLength(1);
  });

  it('counts.plugins는 고유 플러그인 수(7개)', () => {
    const tool = out.nodes.find((n): n is ToolNode => n.kind === 'tool');
    expect(tool?.counts.plugins).toBe(7);
    expect(out.nodes.filter((n) => n.kind === 'plugin')).toHaveLength(7);
  });
});
