/**
 * 단일 HTML 정적 스냅샷 번들러·조립기.
 *
 * Vite JavaScript API로 viewer를 메모리(write: false)에서 IIFE 단일 청크 +
 * 단일 CSS로 빌드한 뒤, ScanResult JSON과 함께 하나의 독립 HTML 문서로 합친다.
 * 생성된 파일은 file://로 바로 열어도 외부 요청·서버 없이 동작한다.
 */
import type { ScanResult } from '@ai-env/schema';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { STATIC_SCAN_ELEMENT_ID } from '../src/staticData.ts';

export interface ViewerBundle {
  js: string;
  css: string;
}

/**
 * HTML `<script type="application/json">` 안에 안전하게 넣기 위해
 * 태그 탈출·줄 구분 문자를 JSON 유니코드 이스케이프로 치환한다.
 */
export function escapeJsonForHtmlScript(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeClosingTag(code: string, tagName: 'script' | 'style'): string {
  const pattern = new RegExp(`</(${tagName})`, 'gi');
  return code.replace(pattern, '<\\/$1');
}

/**
 * viewer 패키지를 메모리에서 단일 JS(IIFE) + 단일 CSS로 번들한다.
 * apiPlugin은 로드하지 않으므로 dev 서버 의존성이 포함되지 않는다.
 */
export async function buildViewerBundle(viewerRoot: string): Promise<ViewerBundle> {
  const output = await build({
    root: viewerRoot,
    mode: 'production',
    configFile: false,
    plugins: [react()],
    logLevel: 'silent',
    build: {
      write: false,
      sourcemap: false,
      cssCodeSplit: false,
      assetsInlineLimit: Number.POSITIVE_INFINITY,
      rollupOptions: {
        output: {
          format: 'iife',
        },
      },
    },
  });

  const outputs = Array.isArray(output) ? output : [output];
  const jsParts: string[] = [];
  const cssParts: string[] = [];

  for (const item of outputs) {
    if (!('output' in item)) continue;
    for (const chunkOrAsset of item.output) {
      if (chunkOrAsset.type === 'chunk') {
        jsParts.push(chunkOrAsset.code);
      } else if (chunkOrAsset.type === 'asset' && chunkOrAsset.fileName.endsWith('.css')) {
        cssParts.push(
          typeof chunkOrAsset.source === 'string'
            ? chunkOrAsset.source
            : Buffer.from(chunkOrAsset.source).toString('utf8'),
        );
      }
    }
  }

  if (jsParts.length === 0) {
    throw new Error('viewer JS 번들을 생성하지 못했습니다');
  }

  return {
    js: jsParts.join('\n'),
    css: cssParts.join('\n'),
  };
}

/** CSS·JS·ScanResult를 단일 독립 HTML 문자열로 조립한다. */
export function assembleSingleHtml(params: {
  bundle: ViewerBundle;
  scanResult: ScanResult;
  title?: string;
}): string {
  const { bundle, scanResult } = params;
  const title =
    params.title ??
    (scanResult.scope.kind === 'project' && scanResult.scope.path !== undefined
      ? `ai-env-map — ${scanResult.scope.path}`
      : 'ai-env-map');

  const safeJson = escapeJsonForHtmlScript(JSON.stringify(scanResult));
  const safeCss = escapeClosingTag(bundle.css, 'style');
  const safeJs = escapeClosingTag(bundle.js, 'script');

  return [
    '<!doctype html>',
    '<html lang="ko">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `    <title>${escapeHtmlText(title)}</title>`,
    `    <style>${safeCss}</style>`,
    '  </head>',
    '  <body>',
    '    <div id="root"></div>',
    `    <script id="${STATIC_SCAN_ELEMENT_ID}" type="application/json">${safeJson}</script>`,
    `    <script>${safeJs}</script>`,
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}
