/**
 * scanner 모듈 로더(api-plugin.ts에서 분리, 150줄 규칙).
 *
 * scanner는 빌드 없이 TS 소스를 exports로 내보내는 workspace 패키지라 Node
 * ESM이 직접 로드할 수 없다(확장자 없는 상대 import). 그래서 최초 스캔 요청
 * 시 tsx의 ESM 로더를 프로세스에 등록한 뒤 동적 import로 로드한다. 설정
 * 파일(vite.config)이 scanner를 정적으로 import하면 Vite 설정 번들링(bundle
 * 로더) 시점에 같은 문제로 실패하므로, 서버 코드는 scanner를 정적으로
 * import하지 않는다.
 */

/** 서버가 쓰는 scanner 공개 함수. */
export interface ScannerModule {
  /** 스캔 실행(@ai-env/scanner runScan 래퍼). */
  runScan: (args: { home: string; project?: string }) => Promise<unknown>;
  /** 스캐너 거부 목록 판정(@ai-env/scanner isDenied). /api/open 재검사에 쓴다. */
  isDenied: (path: string) => boolean;
}

/** tsx ESM 로더를 등록하고 scanner 모듈을 로드해 필요한 함수만 꺼낸다. */
export async function loadScanner(): Promise<ScannerModule> {
  const { register } = await import('tsx/esm/api');
  register();
  const mod = await import('@ai-env/scanner');
  return {
    runScan: ({ home, project }) => mod.runScan({ home, project }),
    isDenied: (path) => mod.isDenied(path),
  };
}
